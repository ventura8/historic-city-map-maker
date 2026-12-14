"""Scratch preflight for seam measurement and the compressed, windowed merge."""

import errno
import shutil
from collections.abc import Sequence
from pathlib import Path

from hcm_pipeline.contract import Errors
from hcm_pipeline.jobs import JobContext, NoRoomError, StepFailedError
from hcm_pipeline.join.plan import Part
from hcm_pipeline.placing.scratch import gigabytes

SCANS_AT_ONCE = 2


def scan_sizes(ctx: JobContext, parts: Sequence[Part]) -> list[int]:
    """The size of every part's scan; one no longer stored ends the job."""
    sizes = []
    for part in parts:
        info = ctx.services.objects.stat(part.scan.path)
        if info is None:
            raise StepFailedError(Errors.JOIN_PART_MISSING, f"the scan of {part.entity_id} is gone", {"frame": part.entity_id})
        sizes.append(info.size)
    return sizes


def needed_to_merge(sizes: Sequence[int], window: int, pieces: int = 0) -> int:
    """Budget one source plus the mosaic and waiting pieces at the sources' compressed byte density."""
    payload = sum(sizes)
    return max(sizes) + payload + (pieces * payload + window - 1) // window


def needed_to_align(sizes: Sequence[int]) -> int:
    """The two scans align stages together."""
    return sum(sorted(sizes)[-SCANS_AT_ONCE:])


def no_room(folder: Path, needed: int, free: int, why: str) -> NoRoomError:
    """`joinNoRoom` with how much the join needs and how much is free, the numbers the message shows (the admin links it to the
    worker's disk, where Free space now is)."""
    params = {"needed": gigabytes(needed), "free": gigabytes(free)}
    return NoRoomError(Errors.JOIN_NO_ROOM, f"{why}: {needed} bytes needed in {folder}, {free} free", params, needed)


def require_room(ctx: JobContext, needed: int) -> None:
    free = shutil.disk_usage(ctx.workdir).free
    if free < needed:
        raise no_room(ctx.workdir, needed, free, "no room for this join")


def out_of_room(folder: Path, frame: str, needed: int, error: OSError) -> Exception:
    """A disk that filled up while a scan came in is `joinNoRoom`: free some and retry. Any other failure stays what it is."""
    if error.errno == errno.ENOSPC:
        return no_room(folder, needed, shutil.disk_usage(folder).free, f"the disk filled up fetching the scan of {frame}")
    return error
