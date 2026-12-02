"""The guard of a path the cloud names on this computer (docs/research/M20-import-local.md §23, the security note).

A queued replacement's path is only a request: these tests write real files, links, FIFOs and sockets in a temporary computer and check
that nothing outside the allowed folders, nothing but a regular picture or zip, and nothing named by `..` is ever let through.
"""

import os
import socket
import zipfile
from pathlib import Path, PurePosixPath

import pytest
from hcm_pipeline.archive.localpath import Folder, LocalPathRefusedError, Picked, allowed_folders, pick, split_entry

HOST = "/home/owner/Downloads"
JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 60
TIFF = b"II*\x00" + b"\x00" * 60
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 56


@pytest.fixture
def computer(tmp_path: Path) -> tuple[Path, Path, tuple[Folder, ...]]:
    """`downloads` (allowed, seen here as another folder than the host's) and `secret` (beside it, never allowed)."""
    downloads = tmp_path / "downloads"
    secret = tmp_path / "secret"
    downloads.mkdir()
    secret.mkdir()
    (secret / "id_rsa").write_bytes(JPEG)
    return downloads, secret, (Folder(PurePosixPath(HOST), downloads),)


def refused(raw: str, folders: tuple[Folder, ...]) -> str:
    with pytest.raises(LocalPathRefusedError) as caught:
        pick(raw, folders)
    return caught.value.reason


def test_happy_path_a_picture_in_the_allowed_folder_is_picked_by_its_bytes(computer: tuple[Path, Path, tuple[Folder, ...]]) -> None:
    """Scenarios: S-P20-HAPPY-LOCAL-GUARD"""
    downloads, _, folders = computer
    (downloads / "maps").mkdir()
    (downloads / "maps" / "Bucuresti 1852.jpg").write_bytes(JPEG)
    (downloads / "a.368").write_bytes(TIFF)
    (downloads / "plan").write_bytes(PNG)

    assert pick(f"{HOST}/maps/Bucuresti 1852.jpg", folders) == Picked((downloads / "maps" / "Bucuresti 1852.jpg").resolve(), "jpeg", None)
    assert pick(f"{HOST}/a.368", folders).kind == "tiff"
    assert pick(f"{HOST}/plan", folders).kind == "png"


def test_happy_path_a_zip_entry_or_folder_is_picked_with_its_plain_entry(computer: tuple[Path, Path, tuple[Folder, ...]]) -> None:
    downloads, _, folders = computer
    with zipfile.ZipFile(downloads / "harti.zip", "w") as archive:
        archive.writestr("Harti/1974/1974 02.tif", TIFF)

    assert pick(f"{HOST}/harti.zip:Harti/1974/1974 02.tif", folders).entry == "Harti/1974/1974 02.tif"
    assert pick(f"{HOST}/harti.zip:Harti/1974/", folders).entry == "Harti/1974/"
    assert pick(f"{HOST}/harti.zip", folders) == Picked((downloads / "harti.zip").resolve(), "zip", None)


def test_bad_path_a_path_outside_the_allowed_folders_is_refused(computer: tuple[Path, Path, tuple[Folder, ...]]) -> None:
    """Scenarios: S-P20-BAD-LOCAL-GUARD"""
    _, _, folders = computer
    assert refused("/home/owner/.ssh/id_rsa", folders) == "outside-folders"
    assert refused("/home/owner/Downloads2/a.jpg", folders) == "outside-folders"
    assert refused("/etc/passwd", folders) == "outside-folders"
    assert refused(f"{HOST}/a.jpg", ()) == "outside-folders"


def test_bad_path_a_parent_part_or_a_relative_path_is_refused_before_anything_is_read(
    computer: tuple[Path, Path, tuple[Folder, ...]],
) -> None:
    """Scenarios: S-P20-BAD-LOCAL-GUARD"""
    _, _, folders = computer
    assert refused(f"{HOST}/../.ssh/id_rsa", folders) == "path-parent"
    assert refused(f"{HOST}/maps/../../secret/id_rsa", folders) == "path-parent"
    assert refused("Downloads/a.jpg", folders) == "path-relative"
    assert refused("harti.zip:Harti/a.tif", folders) == "path-relative"
    assert refused("C:\\Users\\owner\\Downloads\\a.jpg", folders) == "path-relative"
    assert refused(f"{HOST}/harti.zip:../../secret", folders) == "zip-entry"
    assert refused(f"{HOST}/harti.zip:/etc/passwd", folders) == "zip-entry"


def test_bad_path_a_symlink_that_leads_out_of_the_folder_is_refused(computer: tuple[Path, Path, tuple[Folder, ...]]) -> None:
    """Scenarios: S-P20-BAD-LOCAL-GUARD"""
    downloads, secret, folders = computer
    (downloads / "innocent.jpg").symlink_to(secret / "id_rsa")
    (downloads / "inside").symlink_to(secret)
    (downloads / "loop").symlink_to(downloads / "loop")

    assert refused(f"{HOST}/innocent.jpg", folders) == "outside-folders"
    assert refused(f"{HOST}/inside/id_rsa", folders) == "outside-folders"
    assert refused(f"{HOST}/loop", folders) in {"unreadable", "missing"}


def test_happy_path_a_symlink_that_stays_inside_the_folder_is_followed(computer: tuple[Path, Path, tuple[Folder, ...]]) -> None:
    downloads, _, folders = computer
    (downloads / "real.tif").write_bytes(TIFF)
    (downloads / "alias.tif").symlink_to(downloads / "real.tif")

    assert pick(f"{HOST}/alias.tif", folders).file == (downloads / "real.tif").resolve()


def test_bad_path_a_fifo_a_socket_a_device_or_a_folder_is_not_a_file(computer: tuple[Path, Path, tuple[Folder, ...]]) -> None:
    """Scenarios: S-P20-BAD-LOCAL-GUARD"""
    downloads, _, folders = computer
    os.mkfifo(downloads / "pipe.jpg")
    with socket.socket(socket.AF_UNIX) as server:
        server.bind(str(downloads / "sock.jpg"))
        assert refused(f"{HOST}/sock.jpg", folders) == "not-a-file"
    (downloads / "folder.jpg").mkdir()
    (downloads / "null.jpg").symlink_to("/dev/null")
    devices = (Folder(PurePosixPath("/dev"), Path("/dev")),)

    assert refused(f"{HOST}/pipe.jpg", folders) == "not-a-file"
    assert refused(f"{HOST}/folder.jpg", folders) == "not-a-file"
    assert refused(f"{HOST}/null.jpg", folders) == "outside-folders"
    assert refused("/dev/zero", devices) == "not-a-file"


def test_bad_path_a_wrong_type_is_judged_by_its_bytes_not_its_name(computer: tuple[Path, Path, tuple[Folder, ...]]) -> None:
    """Scenarios: S-P20-BAD-LOCAL-GUARD"""
    downloads, _, folders = computer
    (downloads / "keys.jpg").write_bytes(b"-----BEGIN OPENSSH PRIVATE KEY-----\n")
    (downloads / "doc.tif").write_bytes(b"%PDF-1.7\n" + b"\x00" * 60)
    (downloads / "empty.png").write_bytes(b"")
    (downloads / "not-a-zip.zip").write_bytes(JPEG)

    assert refused(f"{HOST}/keys.jpg", folders) == "wrong-type"
    assert refused(f"{HOST}/doc.tif", folders) == "wrong-type"
    assert refused(f"{HOST}/empty.png", folders) == "wrong-type"
    assert refused(f"{HOST}/not-a-zip.zip:a.jpg", folders) == "wrong-type"


def test_bad_path_a_missing_or_unreadable_file_is_said_so(computer: tuple[Path, Path, tuple[Folder, ...]]) -> None:
    downloads, _, folders = computer
    locked = downloads / "locked.jpg"
    locked.write_bytes(JPEG)
    locked.chmod(0)

    assert refused(f"{HOST}/nothing.jpg", folders) == "missing"
    if os.geteuid() != 0:
        assert refused(f"{HOST}/locked.jpg", folders) == "unreadable"


def test_happy_path_the_allowed_folders_come_only_from_this_computers_setting() -> None:
    assert allowed_folders({"HCM_LOCAL_FOLDERS": f"{HOST}=/local/downloads; /mnt/maps=/local/maps"}) == (
        Folder(PurePosixPath(HOST), Path("/local/downloads")),
        Folder(PurePosixPath("/mnt/maps"), Path("/local/maps")),
    )


def test_bad_path_a_malformed_or_missing_setting_allows_nothing() -> None:
    assert allowed_folders({}) == ()
    assert allowed_folders({"HCM_LOCAL_FOLDERS": "relative=/x;/a=relative;/b;;"}) == ()


def test_happy_path_only_the_last_zip_mark_splits_an_entry() -> None:
    assert split_entry("/d/a.zip:b.zip:c.tif") == ("/d/a.zip:b.zip", "c.tif")
    assert split_entry("/d/A.ZIP:x.tif") == ("/d/A.ZIP", "x.tif")
    assert split_entry("/d/plan.tif") == ("/d/plan.tif", None)
