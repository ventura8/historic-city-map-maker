"""Replace a layer from a file on this computer (docs/research/M20-import-local.md §23): the worker's side.

A thread of its own asks `worker.hello` for local work (`claimLocal`); the answer may carry one queued item of this computer, already
marked `reading` for this worker. The item's path is only a request: `archive/localpath.py` decides what is read, inside the folders
the owner allowed on this computer. A refused path, or a file that cannot be read, ends the item at once (`worker.localImportFailed`,
with the reason, also logged here). A file it may read becomes a new archive in the worker's store (a picture copied in, a zip's entry
or folder read in place through the zip guard), is scanned like an archive chosen on the import page, and its report reaches
`worker.archiveReport` with the item's id: the server imports its one series over the layer (§8.9), or fails the item with why.
One item at a time; nothing here ever reaches the browser.
"""

import threading
import zipfile
from collections.abc import Callable, Iterator, Mapping
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Final

import httpx

from hcm_pipeline.archive import report
from hcm_pipeline.archive.intake import ArchiveStore, IntakeError
from hcm_pipeline.archive.localpath import ZIP, Folder, LocalPathRefusedError, Picked, pick
from hcm_pipeline.archive.probe import sha256_file
from hcm_pipeline.archive.safepath import UnsafePathError, inside, relative_path
from hcm_pipeline.archive.sidecar import Sidecar
from hcm_pipeline.archive.zipread import ZipRefusedError
from hcm_pipeline.jobs import LeaseLostError, StepFailedError
from hcm_pipeline.log import get_logger
from hcm_pipeline.steps.gather import sheets_of
from hcm_pipeline.worker.api import ARCHIVE_REPORT, HELLO, LOCAL_IMPORT_FAILED, WorkerApiError
from hcm_pipeline.worker.imports import DEFAULT_LATITUDE, chunks_of, report_body

LOG = get_logger("worker.local_imports")
# How long the thread waits between two asks when nothing was queued (an item found is followed by the next ask at once).
IDLE_SECONDS: Final = 60.0
# The fields of a claimed item in `worker.hello`'s answer, in `Claim`'s order.
CLAIM_KEYS: Final = ("id", "layerId", "path")

# What a call may raise: a refusal, a revoked computer, or the network.
CALL_ERRORS: Final = (WorkerApiError, LeaseLostError, httpx.HTTPError)
# Calls one callable with the worker's ids added by the caller: (name, body) -> its answer, or a `WorkerApiError`.
Caller = Callable[[str, dict[str, object]], Mapping[str, object]]


class ItemFailedError(RuntimeError):
    """The item ends `failed` with `reason` (one of `LOCAL_IMPORT_WORKER_REASONS`)."""

    def __init__(self, reason: str, detail: str) -> None:
        super().__init__(f"{reason}: {detail}")
        self.reason = reason


@dataclass(frozen=True)
class Claim:
    """One item the server handed this worker."""

    item_id: str
    layer_id: str
    path: str
    originals: tuple[str, str] | None = None


def _texts(item: Mapping[str, object]) -> list[str] | None:
    """The item's id, layer and path, when each is text."""
    texts = [value for value in (item.get(key) for key in CLAIM_KEYS) if isinstance(value, str)]
    return texts if len(texts) == len(CLAIM_KEYS) else None


def claim_of(answer: Mapping[str, object]) -> Claim | None:
    """The item in `worker.hello`'s answer, or None."""
    item = answer.get("localImport")
    texts = _texts(item) if isinstance(item, Mapping) else None
    if texts is None or not isinstance(item, Mapping):
        return None
    originals = item.get("originals")
    source = (str(originals["archiveId"]), str(originals["seriesId"])) if isinstance(originals, Mapping) else None
    return Claim(texts[0], texts[1], texts[2], source)


def _wanted(entry: str) -> Callable[[str], bool]:
    """The zip entries an `archive.zip:entry` asks for: that one entry, or every entry under a folder that ends in `/`."""

    def wanted(name: str) -> bool:
        try:
            plain = relative_path(name)
        except UnsafePathError:
            return False
        return plain.startswith(entry) if entry.endswith("/") else plain == entry

    return wanted


def _file_chunks(path: Path) -> Iterator[bytes]:
    with path.open("rb") as source:
        yield from chunks_of(source, path.stat().st_size)


@dataclass
class LocalImports:
    """The local replacements of one worker: `run_once` asks, reads, scans and reports one item."""

    store: ArchiveStore
    folders: tuple[Folder, ...]
    call: Caller
    introduction: Callable[[], Mapping[str, object]]
    now: Callable[[], datetime] = lambda: datetime.now(UTC)
    stopping: threading.Event = field(default_factory=threading.Event)
    # Whether the worker is signed in (its callables would be refused otherwise).
    signed_in: Callable[[], bool] = lambda: True

    def run(self) -> None:
        """Asks and handles items until `stop`: at once after an item, after `IDLE_SECONDS` otherwise."""
        while not self.stopping.is_set():
            handled = self.signed_in() and self.run_once()
            self.stopping.wait(0 if handled else IDLE_SECONDS)

    def stop(self) -> None:
        self.stopping.set()

    def run_once(self) -> bool:
        """One item handled (True), or none was queued for this computer, or the ask was refused (False)."""
        try:
            claim = claim_of(self.call(HELLO, {**self.introduction(), "claimLocal": True, "appendSheets": True}))
        except CALL_ERRORS as error:
            LOG.warning("local replacements: worker.hello refused the ask: %s", error)
            return False
        if claim is None:
            return False
        self.handle(claim)
        return True

    def handle(self, claim: Claim) -> None:
        """The item read, scanned and reported, or failed with its reason (logged here, said to the server)."""
        LOG.info("local replacement %s: layer %s from %s", claim.item_id, claim.layer_id, claim.path)
        archive_id: str | None = None
        try:
            picked = self._pick(claim)
            archive_id = self.store.create()
            self._fill(archive_id, picked)
            if claim.originals is not None:
                self._keep_originals(archive_id, claim.originals)
            self._report(claim, archive_id, picked)
        except ItemFailedError as error:
            LOG.warning("local replacement %s refused: %s", claim.item_id, error)
            if archive_id is not None:
                self.store.discard(archive_id)
            self._fail(claim, error.reason)

    def _keep_originals(self, archive_id: str, originals: tuple[str, str]) -> None:
        """Build a fresh archive. Never overwrite an original with a different sheet at the same path."""
        try:
            rows = sheets_of(self.store, *originals)
            for row in rows:
                self._keep_file(archive_id, originals[0], row)
        except StepFailedError as error:
            raise ItemFailedError("originals-missing", str(error)) from error
        except (IntakeError, UnsafePathError, OSError) as error:
            raise ItemFailedError("unreadable", str(error)) from error

    def _keep_file(self, archive_id: str, original_id: str, row: Mapping[str, object]) -> None:
        path = str(row["path"])
        target = inside(self.store.files(archive_id), path)
        if target.exists():
            if sha256_file(target) != row["sha256"]:
                raise ItemFailedError("sheet-conflict", f"the added file differs from the original at {path}")
            return
        original = inside(self.store.files(original_id), path)
        self.store.receive(archive_id, path, _file_chunks(original), original.stat().st_size)

    def _pick(self, claim: Claim) -> Picked:
        try:
            return pick(claim.path, self.folders)
        except LocalPathRefusedError as error:
            raise ItemFailedError(error.reason, str(error)) from error

    def _fill(self, archive_id: str, picked: Picked) -> None:
        """The archive's files: the picture copied in (its own name), or the zip's wanted entries (or all of them) read in place."""
        try:
            if picked.kind == ZIP:
                self._unzip(archive_id, picked)
            else:
                self.store.receive(archive_id, picked.file.name, _file_chunks(picked.file), picked.file.stat().st_size)
        except (IntakeError, ZipRefusedError, zipfile.BadZipFile) as error:
            raise ItemFailedError("unreadable", str(error)) from error
        except OSError as error:
            raise ItemFailedError("unreadable", str(error)) from error

    def _unzip(self, archive_id: str, picked: Picked) -> None:
        wanted = None if picked.entry is None else _wanted(picked.entry)
        written = self.store.extract(archive_id, picked.file, wanted=wanted).written
        if not written:
            raise ItemFailedError("zip-entry", f"{picked.entry!r} names no file of {picked.file}")

    def _report(self, claim: Claim, archive_id: str, picked: Picked) -> None:
        """The scan and its report with the item's id; a scan that breaks fails the item (`scan-failed`)."""
        try:
            context = report.Context(DEFAULT_LATITUDE, self.now().year, Sidecar())
            made = self.store.scan(archive_id, context)
        except Exception as error:  # any scan failure ends the item visibly; the worker itself goes on
            LOG.exception("local replacement %s: the scan failed", claim.item_id)
            raise ItemFailedError("scan-failed", type(error).__name__) from error
        name = picked.file.name if picked.entry is None else f"{picked.file.name}:{picked.entry}"
        body = report_body(archive_id, name, "zip" if picked.kind == ZIP else "folder", made)
        try:
            self.call(ARCHIVE_REPORT, {**body, "localImportId": claim.item_id})
        except CALL_ERRORS as error:
            LOG.warning("local replacement %s: worker.archiveReport refused: %s", claim.item_id, error)
            raise ItemFailedError("scan-failed", "the report was refused") from error

    def _fail(self, claim: Claim, reason: str) -> None:
        try:
            self.call(LOCAL_IMPORT_FAILED, {"itemId": claim.item_id, "reason": reason})
        except CALL_ERRORS as error:
            LOG.warning("local replacement %s: worker.localImportFailed refused: %s", claim.item_id, error)
