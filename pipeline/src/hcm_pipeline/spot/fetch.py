"""`fetch` of a SPOT scene: CNES's zip streamed into the private bucket (docs/research/M32-spot.md §5).

The scene's file is found again in the catalogue, downloaded with the owner's key into the same resumable upload a USGS delivery takes
(`steps/fetch.py`: checkpoints, a dropped connection resumed), and checked against the size and the MD5 the catalogue announces. CNES keeps
some products on tape: an answer that is not ready makes the job wait, `MAX_WAITS` times at most; a wait uses none of the job's attempts
(`functions/src/imagery/tick-jobs.ts` gives it back). Runs on Google Cloud alone: a local worker holds no key.
"""

import hashlib
from contextlib import AbstractContextManager
from typing import ClassVar, Final

import httpx

from hcm_pipeline.contract import Errors
from hcm_pipeline.jobs import Done, JobContext, StepFailedError, StepResult, Waiting
from hcm_pipeline.model import UsgsImportParams
from hcm_pipeline.objects import CHUNK_BYTES, READ_BYTES, ObjectInfo
from hcm_pipeline.secrets import GEODES_KEY_ID, SecretUnavailableError
from hcm_pipeline.spot.geodes import (
    STORAGE_REFUSED,
    GeodesError,
    KeyRefusedError,
    NoFileError,
    NotReadyError,
    QuotaError,
    SpotFile,
    find_file,
    open_file,
)
from hcm_pipeline.steps.fetch import URL_ATTEMPTS, Checkpoint, Download, delivered, require_city_frame, resuming
from hcm_pipeline.usgs import DownloadOption

PREPARING_SECONDS: Final = 30 * 60
# A day of half hours: past it the archive is said not to answer, and Retry starts a new day.
MAX_WAITS: Final = 48
_CODES: Final[dict[type[GeodesError], str]] = {KeyRefusedError: Errors.GEODES_KEY_REFUSED, NoFileError: Errors.GEODES_BAD_FILE}


class SpotDownload(Download):
    """A delivery opened with the owner's key and stored under the scene's own name."""

    sender = "CNES"
    expired: ClassVar[frozenset[int]] = STORAGE_REFUSED

    def __init__(self, ctx: JobContext, file: SpotFile, checkpoint: Checkpoint, chunk_bytes: int, key: str) -> None:
        super().__init__(ctx, DownloadOption("zip", file.size), checkpoint, chunk_bytes)
        self._key = key

    def _open(self, url: str, headers: dict[str, str]) -> AbstractContextManager[httpx.Response]:
        return open_file(self.ctx.services.downloads, url, self._key, headers)

    def _name(self, _response: httpx.Response, entity_id: str) -> str:
        return f"{entity_id}.zip"


def _checked(ctx: JobContext, info: ObjectInfo, md5: str | None) -> Done:
    """The object with its SHA-256, once its MD5 is the announced one; another is deleted."""
    sha256, found = hashlib.sha256(), hashlib.md5(usedforsecurity=False)
    with ctx.services.objects.open_read(info.path) as stream:
        for block in iter(lambda: stream.read(READ_BYTES), b""):
            sha256.update(block)
            found.update(block)
            ctx.checkpoint()
    if md5 is not None and found.hexdigest() != md5:
        ctx.services.objects.delete(info.path)
        raise StepFailedError(Errors.DOWNLOAD_INCOMPLETE, "the delivery does not have the checksum CNES announced")
    return Done(info, sha256.hexdigest())


def _problem(ctx: JobContext, checkpoint: Checkpoint, error: GeodesError) -> StepResult:
    """A product not ready and a used-up quota make the job wait; every other refusal fails the step."""
    if isinstance(error, (NotReadyError, QuotaError)) and checkpoint.waits < MAX_WAITS:
        checkpoint.waits += 1
        checkpoint.save(ctx)
        reason = "rate-limited" if isinstance(error, QuotaError) else "geodes-preparing"
        return Waiting("waiting_usgs", reason, str(error), ctx.now().plus(PREPARING_SECONDS))
    # The count starts again with the next Retry, which keeps this job and its checkpoint.
    checkpoint.waits = 0
    checkpoint.save(ctx)
    raise StepFailedError(_CODES.get(type(error), Errors.GEODES_UNAVAILABLE), str(error)) from error


class SpotFetchStep:
    name = "fetch"

    def __init__(self, chunk_bytes: int = CHUNK_BYTES) -> None:
        self._chunk_bytes = chunk_bytes

    def run(self, ctx: JobContext) -> StepResult:
        entity = UsgsImportParams.of(ctx.job.params)
        require_city_frame(ctx, entity)
        try:
            key = ctx.services.secrets.read(GEODES_KEY_ID)
        except SecretUnavailableError as error:
            raise StepFailedError(Errors.GEODES_NOT_CONFIGURED, str(error)) from error
        checkpoint = Checkpoint.load(ctx)
        try:
            return self._fetch(ctx, entity, checkpoint, key)
        except GeodesError as error:
            return _problem(ctx, checkpoint, error)

    def _fetch(self, ctx: JobContext, entity: UsgsImportParams, checkpoint: Checkpoint, key: str) -> StepResult:
        file = find_file(ctx.services.downloads, ctx.config.geodes_url, entity.dataset, entity.entity_id)
        info = delivered(ctx, entity, max(file.size, 1)) or self._download(ctx, entity, file, checkpoint, key)
        checkpoint.waits = 0
        checkpoint.clear(ctx)
        return _checked(ctx, info, file.md5)

    def _download(self, ctx: JobContext, entity: UsgsImportParams, file: SpotFile, checkpoint: Checkpoint, key: str) -> ObjectInfo:
        """The delivery; a storage host that refuses the address it was given makes the portal give a fresh one."""
        download = SpotDownload(ctx, file, checkpoint, self._chunk_bytes, key)
        for _ in range(URL_ATTEMPTS):
            info = resuming(download, file.url, entity)
            if info is not None:
                return info
        raise NotReadyError("CNES's storage refused every address the portal gave")
