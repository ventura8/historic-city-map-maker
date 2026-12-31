"""A part's own ground warped once, into a file (docs/research/M8-join-interfaces.md §3).

The merge reads a part many times: each band and the alpha at two levels, then block by block. A warped VRT computes its pixels again
for every read its block cache no longer holds, on one core: a sheet of 394 million pixels held by 289 nodes took six minutes
(the 1988-1995 plan, 2026-12-31). One warp into a tiled file runs on every core the governor gives and is read back in seconds.

Only an archive's original goes to a file: it is merged on the computer that holds the archive, where the scratch folder is a disk. On
Cloud Run the scratch folder is memory, so there a part stays a VRT; so does one the disk has no room for.
"""

import shutil
from pathlib import Path
from typing import Final

from hcm_pipeline.geo import Grid
from hcm_pipeline.rasters import GTIFF_OPTIONS

# Red, green, blue and the alpha, and as much again kept free for the mosaic being written.
BYTES_PER_PX: Final = 4
ROOM_SHARE: Final = 2


def ground_target(folder: Path, name: str, ground: Grid, original: bool) -> tuple[Path, dict[str, object]]:
    """Where a part's ground is warped to, and the warp's own options: a file for an original with room for it, else a VRT."""
    needed = ground.width * ground.height * BYTES_PER_PX * ROOM_SHARE
    if not original or shutil.disk_usage(folder).free < needed:
        return folder / f"{name}.vrt", {"format": "VRT"}
    return folder / f"{name}.tif", {"format": "GTiff", "multithread": True, "creationOptions": list(GTIFF_OPTIONS)}
