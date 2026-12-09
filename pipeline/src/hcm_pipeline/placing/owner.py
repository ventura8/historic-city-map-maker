"""A waiting series placed from the owner's pairs (docs/research/M22-help-calibrate.md §4.1, docs/LESSONS.md, 2026-11-10).

New scans and stitched rasters share native pixel coordinates. Older versions may carry a smaller scan. Scale their saved
pairs to the retained picture before fitting the output warp. If the work folder has expired, stage the version's scan.
"""

from dataclasses import dataclass, replace
from pathlib import Path
from typing import Final

import numpy

from hcm_pipeline.documents import GeorefInfo, ScanInfo
from hcm_pipeline.geo import to_mercator
from hcm_pipeline.georef.lattice import sampled
from hcm_pipeline.georef.transforms import Fit, enabled_gcps, fit
from hcm_pipeline.jobs import JobContext, StepResult, Waiting
from hcm_pipeline.placing import fullres, sheets_io
from hcm_pipeline.placing.checks import Checked, span_pct
from hcm_pipeline.placing.fullres import native_plan
from hcm_pipeline.placing.original import single_original
from hcm_pipeline.placing.output import Placement, finish, param_int
from hcm_pipeline.placing.raster_io import Pair
from hcm_pipeline.placing.rebuild import rebuilt
from hcm_pipeline.placing.series import ENCODINGS
from hcm_pipeline.placing.sheet_plan import SheetPlans
from hcm_pipeline.placing.stitched import STITCHED
from hcm_pipeline.steps.common import gdal_step
from hcm_pipeline.steps.georef import recorded
from hcm_pipeline.steps.warp import scan_size

OWNER_METHOD: Final = "gcps"
PICTURE_GONE: Final = "the stitched picture is gone: the pairs are warped on the scan they were placed on"
WARP_WHAT: Final = "warp the series by the owner's pairs"
NOT_ENOUGH: Final = "Your points are too few, or lie almost in a line, for the chosen fit: add a few more, spread over the map."


def owner_pairs(georef: GeorefInfo | None) -> GeorefInfo | None:
    """The owner's pairs `imagery.saveGcps` wrote, else None (the class's placer runs)."""
    return georef if georef is not None and georef.method == OWNER_METHOD and georef.gcps else None


@dataclass(frozen=True)
class Picture:
    """What is warped: the stitched picture (or the scan) and the factors from the scan's pixels to its own."""

    path: Path
    sx: float
    sy: float


def _original(ctx: JobContext, scan: ScanInfo) -> Picture | None:
    """A single map's original when available, including for older imports that kept a reduced scan."""
    copy = single_original(ctx)
    if copy is None:
        return None
    width, height = scan_size(copy)
    ctx.log.info(f"the pairs are warped on the original, {width} x {height} px", ctx.step)
    return Picture(copy, width / max(scan.width, 1), height / max(scan.height, 1))


def _stage_parts(ctx: JobContext, local: Path) -> None:
    """The stitched picture's parts (`fullres`) beside it, when the parked job kept them and they are not here already."""
    name = fullres.sidecar(local).name
    if local.is_file() and not fullres.sidecar(local).is_file() and ctx.services.objects.stat(ctx.work_file(name)) is not None:
        ctx.stage(ctx.work_file(name), name)


def _stitched_here(ctx: JobContext) -> Path:
    """`stitched.tif` where this run left it, else staged from the parked job's files when it is there."""
    local = ctx.local(STITCHED)
    if not local.is_file() and ctx.services.objects.stat(ctx.work_file(STITCHED)) is not None:
        local = ctx.stage(ctx.work_file(STITCHED), STITCHED)
    return local


def parts_fit(local: Path, size: tuple[int, int]) -> bool:
    """True when the picture's parts record is there and was written for a canvas of its shape. A record of an older layout (the
    plan cadastral 1911-1914's, kept beside a picture stitched again by the owner's layout; lesson of 2026-11-24) is removed, so the
    record is rebuilt from the layout that made the picture."""
    found = fullres.read_parts(local) if fullres.sidecar(local).is_file() else None
    if found is not None and fullres.same_shape(found.size, size):
        return True
    fullres.sidecar(local).unlink(missing_ok=True)
    return False


def _saved_scan(ctx: JobContext, scan: ScanInfo) -> Picture:
    path = ctx.stage(scan.path, "scan.tif")
    record = ctx.version_file(fullres.VERSION_RECORD)
    if ctx.services.objects.stat(record) is not None:
        ctx.stage(record, fullres.sidecar(path).name)
    return Picture(path, 1.0, 1.0)


def picture_of(ctx: JobContext, scan: ScanInfo) -> Picture:
    """A single map's original, else `stitched.tif` where this run or the parked one left it, else the scan the pairs were placed on."""
    original = _original(ctx, scan)
    if original is not None:
        return original
    local = _stitched_here(ctx)
    if not local.is_file():
        ctx.log.info(PICTURE_GONE, ctx.step)
        return _saved_scan(ctx, scan)
    _stage_parts(ctx, local)
    width, height = scan_size(local)
    if not parts_fit(local, (width, height)):
        rebuilt(ctx, local, (width, height))
    return Picture(local, width / max(scan.width, 1), height / max(scan.height, 1))


def lattice_pairs(fitted: Fit, scan: ScanInfo, picture: Picture) -> list[Pair]:
    """The fit's places at a lattice over the scan (a spline: its enabled pairs), in the picture's pixels."""
    if fitted.transform.kind == "tps":
        points = [(*to_mercator(gcp.lng, gcp.lat), gcp.x, gcp.y) for gcp in enabled_gcps(fitted.gcps)]
    else:
        points = [node.as_point() for node in sampled(fitted.transform.to_lnglat, scan.width, scan.height)]
    return [Pair(px * picture.sx, py * picture.sy, mx, my) for mx, my, px, py in points]


def _checked(fitted: Fit, scan: ScanInfo) -> Checked:
    pixels = numpy.array([(gcp.x, gcp.y) for gcp in enabled_gcps(fitted.gcps)], numpy.float64).reshape(-1, 2)
    # Never the fit's own RMSE: it flatters (a poly2 through 12 pairs nearly interpolates them); no check means no figure.
    spread = span_pct(pixels, (0.0, 0.0, float(scan.width), float(scan.height)))
    return Checked(fitted.checkpoint_rmse_m, fitted.checkpoint_count, 0, spread, None)


def _park_again(ctx: JobContext) -> Waiting:
    """The series waits again with its help (and stitched picture) as it was, a new note, and the owner's pairs kept."""
    ctx.update_version({"state": "needs_gcps", "help.note": NOT_ENOUGH, "help.at": ctx.now()})
    ctx.log.info(f"waits for a person again: {NOT_ENOUGH}", ctx.step)
    return Waiting("awaiting_gcps", "gcps", NOT_ENOUGH)


def _scaled_sheets(plans: SheetPlans, picture: Picture) -> SheetPlans:
    own = {
        index: replace(sheet, pairs=tuple(replace(pair, px=pair.px * picture.sx, py=pair.py * picture.sy) for pair in sheet.pairs))
        for index, sheet in plans.own.items()
    }
    return SheetPlans(own, plans.excluded)


def _measure(
    fitted: Fit, scan: ScanInfo, sheets: tuple[SheetPlans, dict[int, sheets_io.Record]], parts: fullres.Recorded | None
) -> tuple[GeorefInfo, Checked]:
    record = recorded(fitted, OWNER_METHOD)
    checked = _checked(fitted, scan)
    if parts is None or not sheets[1]:
        return record, checked
    error, count = sheets_io.joined_checks(parts.on((scan.width, scan.height)), sheets, record)
    record = replace(record, checkpoint_rmse_m=error, checkpoint_count=count, kind="leave-one-out" if count else None)
    return record, replace(checked, rmse_m=error, count=count)


def place_from_pairs(ctx: JobContext, georef: GeorefInfo) -> StepResult:
    """The series warped through the owner's pairs, or parked again when they cannot fix the transform."""
    scan = ctx.version.scan
    fitted = fit(georef.transform, georef.gcps)
    if scan is None or not isinstance(fitted, Fit):
        return _park_again(ctx)
    params = ctx.job.params
    encoding = str(params.get("encoding")) if params.get("encoding") in ENCODINGS else "grey"
    picture = picture_of(ctx, scan)
    plan = native_plan(picture.path, lattice_pairs(fitted, scan, picture), True, encoding == "lineart")
    target = ctx.local("warped.tif")
    sheets = sheets_io.read_sheets(ctx)
    scaled = _scaled_sheets(sheets[0], picture)
    warped, originals = gdal_step(
        ctx, lambda: fullres.composite_result(picture.path, target, plan, lambda line: ctx.log.info(line, ctx.step), scaled), WARP_WHAT
    )
    fullres.keep_for_version(ctx, picture.path)
    record, checked = _measure(fitted, scan, sheets, originals)
    ctx.update_version({"georef": record.as_record()})
    scale = param_int(params, "scaleDenominator")
    placement = Placement(OWNER_METHOD, encoding, checked, True, scale, params.get("paperTransparent") is True)
    placed = param_int(ctx.version.source, "sheetCount", 1) or 1
    return finish(ctx, placement, warped, placed)
