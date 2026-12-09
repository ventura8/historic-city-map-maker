"""The worker's side of a local replacement (docs/research/M20-import-local.md §23): claim, guard, intake, report, or the refusal.

`worker.hello`, `worker.archiveReport` and `worker.localImportFailed` are a fake; the archive store, the zip guard and the path guard are
the real ones over a temporary computer.
"""

import zipfile
from collections.abc import Callable, Mapping
from pathlib import Path, PurePosixPath

import httpx
import pytest
from hcm_pipeline.archive import report, sidecar
from hcm_pipeline.archive.intake import ArchiveStore
from hcm_pipeline.archive.localpath import Folder
from hcm_pipeline.archive.model import Probe
from hcm_pipeline.worker.api import ARCHIVE_REPORT, HELLO, LOCAL_IMPORT_FAILED, WorkerApiError
from hcm_pipeline.worker.local_imports import Claim, LocalImports, claim_of

HOST = "/home/owner/Downloads"
JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 60
ITEM = "li-mwzz0000-plan-1911"


def probed(path: Path) -> Probe:
    return Probe("jpeg", 4000, 3000, 3, 8, "rgb") if path.read_bytes()[:3] == JPEG[:3] else Probe("unknown")


class Server:
    """The three callables: what each was sent, the hello's item, and a refusal to raise for one name."""

    def __init__(self, item: Mapping[str, object] | None = None) -> None:
        self.item = item
        self.sent: list[tuple[str, dict[str, object]]] = []
        self.refuse: dict[str, Exception] = {}
        self.on_hello: Callable[[], None] = lambda: None

    def __call__(self, name: str, body: dict[str, object]) -> Mapping[str, object]:
        self.sent.append((name, body))
        if name in self.refuse:
            raise self.refuse[name]
        if name == HELLO:
            self.on_hello()
            item, self.item = self.item, None
            return {"pollSeconds": 5, "heartbeatSeconds": 30, **({"localImport": item} if item else {})}
        return {}

    def bodies(self, name: str) -> list[dict[str, object]]:
        return [body for each, body in self.sent if each == name]


@pytest.fixture
def downloads(tmp_path: Path) -> Path:
    folder = tmp_path / "downloads"
    folder.mkdir()
    return folder


def imports(tmp_path: Path, downloads: Path, server: Server, prober: Callable[[Path], Probe] = probed) -> LocalImports:
    store = ArchiveStore(tmp_path / "work", prober)
    return LocalImports(store, (Folder(PurePosixPath(HOST), downloads),), server, lambda: {"version": "1.0.0"})


def item(path: str) -> dict[str, object]:
    return {"id": ITEM, "layerId": "plan-1911", "path": path}


def test_happy_path_a_picture_is_copied_scanned_and_reported_with_its_item(tmp_path: Path, downloads: Path) -> None:
    """Scenarios: S-P20-HAPPY-LOCAL-REPLACE"""
    (downloads / "Bucuresti 1852.jpg").write_bytes(JPEG)
    server = Server(item(f"{HOST}/Bucuresti 1852.jpg"))

    assert imports(tmp_path, downloads, server).run_once() is True

    assert server.bodies(HELLO) == [{"version": "1.0.0", "claimLocal": True, "appendSheets": True}]
    [sent] = server.bodies(ARCHIVE_REPORT)
    assert sent["localImportId"] == ITEM
    assert sent["name"] == "Bucuresti 1852.jpg"
    assert sent["source"] == "folder"
    assert sent["fileCount"] == 1
    assert server.bodies(LOCAL_IMPORT_FAILED) == []


def test_happy_path_a_zip_folder_is_read_in_place_only_for_its_entries(tmp_path: Path, downloads: Path) -> None:
    with zipfile.ZipFile(downloads / "harti.zip", "w") as archive:
        archive.writestr("Harti/1895/1.jpg", JPEG)
        archive.writestr("Harti/1895/2.jpg", JPEG)
        archive.writestr("Harti/1911/x.jpg", JPEG)
    server = Server(item(f"{HOST}/harti.zip:Harti/1895/"))
    local = imports(tmp_path, downloads, server)

    local.run_once()

    [sent] = server.bodies(ARCHIVE_REPORT)
    files = sorted(path.name for path in local.store.files(str(sent["archiveId"])).rglob("*.jpg"))
    assert files == ["1.jpg", "2.jpg"]
    assert sent["name"] == "harti.zip:Harti/1895/"
    assert sent["source"] == "zip"


def test_bad_path_a_path_outside_the_folders_fails_the_item_and_reads_nothing(tmp_path: Path, downloads: Path) -> None:
    """Scenarios: S-P20-BAD-LOCAL-REPLACE"""
    server = Server(item("/home/owner/.ssh/id_rsa"))
    local = imports(tmp_path, downloads, server)

    local.run_once()

    assert server.bodies(LOCAL_IMPORT_FAILED) == [{"itemId": ITEM, "reason": "outside-folders"}]
    assert server.bodies(ARCHIVE_REPORT) == []
    assert local.store.held() == []


def test_bad_path_a_zip_entry_that_names_nothing_fails_and_leaves_no_archive(tmp_path: Path, downloads: Path) -> None:
    """Scenarios: S-P20-BAD-LOCAL-REPLACE"""
    with zipfile.ZipFile(downloads / "harti.zip", "w") as archive:
        archive.writestr("Harti/a.jpg", JPEG)
    server = Server(item(f"{HOST}/harti.zip:Harti/none.jpg"))

    imports(tmp_path, downloads, server).run_once()

    assert server.bodies(LOCAL_IMPORT_FAILED) == [{"itemId": ITEM, "reason": "zip-entry"}]
    assert not any((tmp_path / "work" / "import").iterdir())


def test_bad_path_a_broken_zip_is_unreadable(tmp_path: Path, downloads: Path) -> None:
    (downloads / "broken.zip").write_bytes(b"PK\x03\x04" + b"\x00" * 60)
    server = Server(item(f"{HOST}/broken.zip"))

    imports(tmp_path, downloads, server).run_once()

    assert server.bodies(LOCAL_IMPORT_FAILED) == [{"itemId": ITEM, "reason": "unreadable"}]


def test_bad_path_a_refused_report_fails_the_item_visibly(tmp_path: Path, downloads: Path) -> None:
    (downloads / "a.jpg").write_bytes(JPEG)
    server = Server(item(f"{HOST}/a.jpg"))
    server.refuse[ARCHIVE_REPORT] = WorkerApiError("apiError.worker.notHolder", "taken")

    imports(tmp_path, downloads, server).run_once()

    assert server.bodies(LOCAL_IMPORT_FAILED) == [{"itemId": ITEM, "reason": "scan-failed"}]


def test_bad_path_a_scan_that_breaks_fails_the_item(tmp_path: Path, downloads: Path) -> None:
    (downloads / "a.jpg").write_bytes(JPEG)
    server = Server(item(f"{HOST}/a.jpg"))

    def broken(_path: Path) -> Probe:
        raise RuntimeError("probe crashed")

    imports(tmp_path, downloads, server, broken).run_once()

    assert server.bodies(LOCAL_IMPORT_FAILED) == [{"itemId": ITEM, "reason": "scan-failed"}]


def test_bad_path_nothing_queued_or_a_refused_ask_does_nothing(tmp_path: Path, downloads: Path) -> None:
    server = Server()
    local = imports(tmp_path, downloads, server)
    assert local.run_once() is False

    server.refuse[HELLO] = httpx.ConnectError("offline")
    assert local.run_once() is False
    server.refuse[LOCAL_IMPORT_FAILED] = WorkerApiError("apiError.worker.notHolder", "taken")
    del server.refuse[HELLO]
    server.item = item("/etc/passwd")
    assert local.run_once() is True


def test_happy_path_the_thread_asks_while_signed_in_until_stopped(tmp_path: Path, downloads: Path) -> None:
    server = Server()
    local = imports(tmp_path, downloads, server)
    server.on_hello = local.stop

    local.run()

    assert len(server.bodies(HELLO)) == 1


def test_bad_path_a_signed_out_worker_asks_nothing(tmp_path: Path, downloads: Path) -> None:
    server = Server()
    local = imports(tmp_path, downloads, server)

    def signed_out() -> bool:
        local.stop()
        return False

    local.signed_in = signed_out
    local.run()

    assert server.sent == []


def test_bad_path_an_answer_without_a_whole_item_is_no_claim() -> None:
    assert claim_of({}) is None
    assert claim_of({"localImport": "x"}) is None
    assert claim_of({"localImport": {"id": ITEM, "layerId": 1, "path": "/a"}}) is None
    assert claim_of({"localImport": item("/a")}) == Claim(ITEM, "plan-1911", "/a")


def test_add_sheets_keeps_originals_and_refuses_a_conflicting_path(tmp_path: Path, downloads: Path) -> None:
    server = Server()
    local = imports(tmp_path, downloads, server)
    archive_id = local.store.create()
    original = "Plan 1911/Seria 9/A.jpg"
    for row in (9, 11):
        for column in ("A", "B"):
            path = f"Plan 1911/Seria {row}/{column}.jpg"
            data = JPEG + path.encode()
            local.store.receive(archive_id, path, [data], len(data))
    scanned = local.store.scan(archive_id, report.Context(44.43, 2026, sidecar.Sidecar()))
    source = {"archiveId": archive_id, "seriesId": scanned.series[0]["seriesId"]}
    additions = downloads / "extra.zip"
    with zipfile.ZipFile(additions, "w") as archive:
        archive.writestr("Plan 1911/Seria 10/A.jpg", JPEG)
    request = {**item(f"{HOST}/extra.zip"), "originals": source}
    server.item = request
    local.run_once()
    [sent] = server.bodies(ARCHIVE_REPORT)
    assert sent["fileCount"] == 5
    series = sent["series"]
    assert isinstance(series, list)
    assert len(series) == 1
    assert (local.store.files(str(sent["archiveId"])) / original).read_bytes() == JPEG + original.encode()
    with zipfile.ZipFile(additions, "w") as archive:
        archive.writestr(original, JPEG + b"changed")
    server.item = request
    local.run_once()
    assert server.bodies(LOCAL_IMPORT_FAILED) == [{"itemId": ITEM, "reason": "sheet-conflict"}]
    assert (local.store.files(archive_id) / original).read_bytes() == JPEG + original.encode()
    (local.store.files(archive_id) / original).unlink()
    server.item = request
    local.run_once()
    assert server.bodies(LOCAL_IMPORT_FAILED)[-1] == {"itemId": ITEM, "reason": "originals-missing"}
