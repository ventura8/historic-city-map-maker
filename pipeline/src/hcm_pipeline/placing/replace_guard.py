"""The placement guard of a replacing version (docs/research/M20-import-local.md §26, 2026-12-06).

A version imported over a layer already on the map ("Replace existing layer", or any later version of that layer) shows the same
place as the layer's live version. An automatic placement whose footprint centre lies more than `CENTRE_LIMIT_M` from the live
version's, or whose area differs from it by more than `AREA_LIMIT`, is never offered as good: Bucharest plans placed near Buftea,
about 15 km away, with suggested pairs agreeing to 12-16 m (lesson of 2026-12-06). The version waits for points (`OFF_PLACE`) with
one line saying why; the owner's own pairs are their call and never meet the guard.
"""

import math
from collections.abc import Mapping
from pathlib import Path
from typing import Final

from hcm_pipeline.geo import Bounds, MercatorBox, ground_scale, to_lnglat
from hcm_pipeline.jobs import JobContext
from hcm_pipeline.raster import gdal

CENTRE_LIMIT_M: Final = 1000.0
AREA_LIMIT: Final = 0.30
OFF_PLACE: Final = "off-place"
FIX: Final = "open the version and place a few points in the georeferencer."
FAR_NOTE: Final = "This version would land {km:.1f} km from the map already on the site, so it is not offered: " + FIX
SIZE_NOTE: Final = "This version would cover {pct:.0f} % of the ground of the map already on the site, so it is not offered: " + FIX


def live_version(ctx: JobContext) -> tuple[str, Mapping[str, object]] | None:
    """The layer's live version (`currentVersion`) when it is another version than this one, with its document; else None."""
    layer = ctx.read(f"cities/{ctx.city}/layers/{ctx.version.layer_id}")
    version_id = layer.get("currentVersion") if layer else None
    if not isinstance(version_id, str) or version_id == ctx.version.id:
        return None
    record = ctx.read(ctx.version_path(version_id))
    return None if record is None else (version_id, record)


def live_box(record: Mapping[str, object]) -> MercatorBox | None:
    """A version's footprint, its `output.bounds` in Mercator metres; None when it has none."""
    output = record.get("output")
    if not isinstance(output, Mapping):
        return None
    try:
        return Bounds.of(output.get("bounds")).mercator()
    except ValueError:
        return None


def _centre(box: MercatorBox) -> tuple[float, float]:
    return (box.left + box.right) / 2, (box.bottom + box.top) / 2


def off_by(new: MercatorBox, live: MercatorBox) -> str | None:
    """Why `new` is not where `live` lies (its centre too far, or its area too different), in one line; None when it is."""
    (nx, ny), (lx, ly) = _centre(new), _centre(live)
    gap_m = math.hypot(nx - lx, ny - ly) * ground_scale(to_lnglat(lx, ly)[1])
    if gap_m > CENTRE_LIMIT_M:
        return FAR_NOTE.format(km=gap_m / 1000)
    share = (new.width * new.height) / max(live.width * live.height, 1e-9)
    return SIZE_NOTE.format(pct=share * 100) if abs(share - 1) > AREA_LIMIT else None


def raster_box(path: Path) -> MercatorBox:
    """A north-up EPSG:3857 raster's box (the placers' `warped.tif`)."""
    dataset = gdal.Open(str(path))
    left, dx, _, top, _, dy = dataset.GetGeoTransform()
    right, bottom = left + dx * dataset.RasterXSize, top + dy * dataset.RasterYSize
    dataset.Close()
    return MercatorBox(left, min(top, bottom), right, max(top, bottom))


def guard_note(ctx: JobContext, box: MercatorBox) -> str | None:
    """Why a placement of footprint `box` is not offered, when the layer has a live version with a footprint; else None."""
    found = live_version(ctx)
    if found is None:
        return None
    live = live_box(found[1])
    if live is None:
        return None
    note = off_by(box, live)
    if note is not None:
        ctx.log.warn(f"{OFF_PLACE}: against live version {found[0]}: {note}", ctx.step)
    return note
