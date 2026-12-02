"""The guard of a path the cloud names on this computer (docs/research/M20-import-local.md §23, its security note).

A queued replacement (`cities/{city}/localImports/{item}`) names a file on the owner's computer, and anyone who can write that item (a
stolen admin session, a rules bug, a compromised function) could name any file: its bytes would end up as a map layer. The path is
therefore only a request. This module decides, on the worker alone, what it may read:

- the path is absolute and has no `..` part (`path-relative`, `path-parent`), and maps onto one of the **allowed folders**, which come
  from this computer only (the starter's `HCM_LOCAL_FOLDERS`, the owner's Downloads by default), never from the cloud;
- once every symlink is followed (`os.path.realpath`), it still lies inside that folder's real place (`outside-folders`);
- it is a regular file, opened without following a last symlink and without blocking on a FIFO, and checked again on the open file
  (`not-a-file`: a device, a socket, a FIFO or a folder), present (`missing`) and readable (`unreadable`);
- its first bytes say a picture (JPEG, TIFF, PNG) or a zip, whatever its name says (`wrong-type`, `archive/magic.py`); a zip's
  `archive.zip:entry` names one entry, or a folder of entries when it ends in `/` (`zip-entry` when it is not a plain relative path).

Every refusal is a `LocalPathRefusedError` with its reason; the caller logs it and fails the item visibly.
"""

import os
import stat
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from typing import Final

from hcm_pipeline.archive import magic
from hcm_pipeline.archive.safepath import UnsafePathError, relative_path

FOLDERS_ENV: Final = "HCM_LOCAL_FOLDERS"
PICTURES: Final = frozenset({"jpeg", "tiff", "bigtiff", "png"})
ZIP: Final = "zip"
ZIP_MARK: Final = ".zip:"
_PAIRS: Final = ";"
_PAIR: Final = "="
_PARENT: Final = ".."


class LocalPathRefusedError(ValueError):
    """The path is not read; `reason` is one of `LOCAL_IMPORT_WORKER_REASONS` (`packages/shared/src/schemas/local-import.ts`)."""

    def __init__(self, reason: str, detail: str) -> None:
        super().__init__(f"{reason}: {detail}")
        self.reason = reason


@dataclass(frozen=True)
class Folder:
    """An allowed folder: as the owner's computer names it (`host`), and where this process sees it (`local`)."""

    host: PurePosixPath
    local: Path


@dataclass(frozen=True)
class Picked:
    """A path the guard let through: the regular file to read, its sniffed kind, and the zip entry asked for (or None)."""

    file: Path
    kind: str
    entry: str | None


def _folder(pair: str) -> Folder | None:
    host, sep, local = pair.partition(_PAIR)
    if not sep or not host.startswith("/") or not local.startswith("/"):
        return None
    return Folder(PurePosixPath(host), Path(local))


def allowed_folders(environ: Mapping[str, str]) -> tuple[Folder, ...]:
    """`HCM_LOCAL_FOLDERS` (`<host folder>=<folder here>;...`, set by the starter on this computer); none when unset or malformed."""
    pairs = (_folder(each.strip()) for each in environ.get(FOLDERS_ENV, "").split(_PAIRS) if each.strip())
    return tuple(folder for folder in pairs if folder is not None)


def split_entry(raw: str) -> tuple[str, str | None]:
    """`archive.zip:entry` -> (`archive.zip`, `entry`); any other path -> (path, None). The last `.zip:` splits (case ignored)."""
    at = raw.lower().rfind(ZIP_MARK)
    if at < 0:
        return raw, None
    end = at + len(ZIP_MARK)
    return raw[: end - 1], raw[end:]


def _entry(entry: str | None) -> str | None:
    """The zip entry as a plain relative path (a folder keeps its trailing `/`), or `zip-entry`."""
    if entry is None:
        return None
    folder = entry.endswith("/")
    try:
        plain = relative_path(entry.rstrip("/"))
    except UnsafePathError as error:
        raise LocalPathRefusedError("zip-entry", repr(entry)) from error
    return plain + "/" if folder else plain


def _requested(raw: str) -> PurePosixPath:
    """The asked path: absolute, without `..`."""
    path = PurePosixPath(raw)
    if not path.is_absolute():
        raise LocalPathRefusedError("path-relative", repr(raw))
    if _PARENT in path.parts:
        raise LocalPathRefusedError("path-parent", repr(raw))
    return path


def _mapped(path: PurePosixPath, folders: tuple[Folder, ...]) -> tuple[Folder, Path]:
    """The allowed folder the path lies under, as the owner named it, and the path where this process sees it."""
    for folder in folders:
        if path.is_relative_to(folder.host):
            return folder, folder.local.joinpath(*path.relative_to(folder.host).parts)
    raise LocalPathRefusedError("outside-folders", str(path))


def _resolved(local: Path, folder: Folder) -> Path:
    """Every symlink followed; still inside the folder's own real place, or `outside-folders`."""
    try:
        real = Path(os.path.realpath(local, strict=True))
        base = Path(os.path.realpath(folder.local, strict=True))
    except FileNotFoundError as error:
        raise LocalPathRefusedError("missing", str(local)) from error
    except OSError as error:
        raise LocalPathRefusedError("unreadable", str(local)) from error
    if not real.is_relative_to(base):
        raise LocalPathRefusedError("outside-folders", f"{local} leads to {real}")
    return real


def _head(real: Path) -> bytes:
    """The first bytes of a regular file, opened without following a link and without waiting on a FIFO; checked on the open file."""
    try:
        kind = os.lstat(real).st_mode
        if not stat.S_ISREG(kind):
            raise LocalPathRefusedError("not-a-file", str(real))
        handle = os.open(real, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except PermissionError as error:
        raise LocalPathRefusedError("unreadable", str(real)) from error
    except OSError as error:
        raise LocalPathRefusedError("not-a-file", str(real)) from error
    try:
        if not stat.S_ISREG(os.fstat(handle).st_mode):
            raise LocalPathRefusedError("not-a-file", str(real))
        return os.read(handle, magic.HEAD_BYTES)
    finally:
        os.close(handle)


def _kind(head: bytes, entry: str | None, real: Path) -> str:
    """A picture, or a zip (always a zip when an entry is named), judged by the bytes, never by the name."""
    kind = magic.sniff(head)
    allowed = {ZIP} if entry is not None else PICTURES | {ZIP}
    if kind not in allowed:
        raise LocalPathRefusedError("wrong-type", f"{real} is {kind}")
    return kind


def pick(raw: str, folders: tuple[Folder, ...]) -> Picked:
    """The file `raw` names, if the guard lets it through; `LocalPathRefusedError` with its reason otherwise."""
    path_text, entry_text = split_entry(raw)
    requested = _requested(path_text)
    entry = _entry(entry_text)
    folder, local = _mapped(requested, folders)
    real = _resolved(local, folder)
    return Picked(real, _kind(_head(real), entry, real), entry)
