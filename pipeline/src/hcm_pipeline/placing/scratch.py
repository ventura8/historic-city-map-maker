"""Whether a series' canvas and its warp fit the scratch folder, checked before either is written (LESSONS 2026-11-30).

A stitched or grid import keeps no per-sheet file: each sheet is read through an in-memory VRT and pasted, window by window, into
one tiled compressed canvas (`native_canvas`) or warped straight into the series' `warped.tif` (`render`). What grows on disk is
those one or two outputs, so the need is their pixels; compression only ever helps, so a pixel counts a byte a band (as `join/room`).
A disk short of that fails before hours of rendering, with how much is needed, how much is free and where.
"""

import math
import shutil
from pathlib import Path
from typing import Final

from hcm_pipeline.contract import Errors
from hcm_pipeline.jobs import StepFailedError

GIGABYTE: Final = 1_000_000_000


def gigabytes(size: int) -> str:
    """Bytes as gigabytes with one decimal, rounded up: the figure the message shows."""
    return f"{math.ceil(size / GIGABYTE * 10) / 10:.1f}"


def no_room(folder: Path, needed: int, free: int) -> StepFailedError:
    params = {"needed": gigabytes(needed), "free": gigabytes(free), "folder": str(folder)}
    return StepFailedError(Errors.IMPORT_NO_ROOM, f"{needed} bytes needed to render the series in {folder}, {free} free", params)


def require_room(folder: Path, needed: int) -> None:
    """StepFailedError(`importNoRoom`) when the disk holding `folder` has less than `needed` bytes free."""
    free = shutil.disk_usage(folder).free
    if free < needed:
        raise no_room(folder, needed, free)
