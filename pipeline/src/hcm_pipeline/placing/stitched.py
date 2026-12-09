"""The stitched picture a waiting series leaves (docs/research/M22-help-calibrate.md §4.1): the admin works on one picture, never on
thousands of sheets.

Whatever a grid, an atlas or a pieces series could not prove on its own, its sheets were already joined into one canvas (the grid's
mosaic from its names and frames, the atlas's pages by their edges or their overlaps, the pieces by their overlaps). That canvas is
kept beside the job's files (`stitched.tif`: it stays where the job runs, as `warped.tif` does) and a preview of it (`stitched.jpg`, its
long side at most `PREVIEW_PX`, the georeferencer's own preview size) goes up with the version, which the Help calibrate wizard lays
over the map. The georeferencer gets it too, as it gets a frame's: the picture as the version's `scan` (native `scan.tif` and
`scan-preview.jpg`) and the city window's OpenStreetMap lines as its `reference` (`reference-osm.png`), so an
archive series waiting for points opens there like any frame (never Mapbox Satellite). The version's `help.stitched` says what it
holds: its size, how many parts joined, which were left out and why, and the joins' quality (the matched overlaps' inliers and
their residual, in canvas pixels), and for an automatic layout its summary (`layout`, M20 §19).
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Final

import numpy

from hcm_pipeline.archive import model
from hcm_pipeline.contract import Errors
from hcm_pipeline.documents import ReferenceInfo
from hcm_pipeline.geo import Grid
from hcm_pipeline.images import write_jpeg, write_png
from hcm_pipeline.jobs import JobContext, StepFailedError, Waiting
from hcm_pipeline.osm import draw
from hcm_pipeline.placing import assemble, fullres, native_canvas, scratch, sheets_io
from hcm_pipeline.placing.map_picture import keep_picture
from hcm_pipeline.placing.output import wait_for_help
from hcm_pipeline.placing.raster_io import RGB, tiled_copy
from hcm_pipeline.placing.reference import city_window, osm_features_cached, window_resolution
from hcm_pipeline.placing.streets import UInt8Array
from hcm_pipeline.rasters import raster_info
from hcm_pipeline.steps.common import publish_scan, scan_preview
from hcm_pipeline.steps.reference import osm_overlay

STITCHED: Final = "stitched.tif"
PREVIEW: Final = "stitched.jpg"
PREVIEW_PX: Final = 4096
PREVIEW_QUALITY: Final = 85
REFERENCE_PX: Final = 4096
LEFT_OUT_MAX: Final = model.STITCHED_LEFT_OUT_MAX
# The picture's width and height at most (`stitchedSchema`): GDAL's own raster limit. The canvas is written in tiled windows
# (`native_canvas`), so memory never follows its size; its disk is checked by `scratch.require_room` before it is written.
MAX_PX: Final = model.STITCHED_MAX_PX
# The parts' share of the canvas at least: under it the layout put some parts far from the others (two sheets 120,000 px apart
# cover 0.1 %), while a real plan with missing sheets still covers far more (the 1911-1914 cadastral plan: 124 of 280 cells, 44 %).
COVERAGE_MIN: Final = 0.02
NAME_MAX: Final = 200
# Why a part is not in the stitched picture: no frame was found on it (a grid's sheet), or it shares no edge or overlap.
NO_FRAME: Final = model.LEFT_OUT_REASONS[0]
NO_JOIN: Final = model.LEFT_OUT_REASONS[1]


@dataclass(frozen=True)
class JoinQuality:
    """The joins found by matching: how many, their agreeing matches on average, and the inliers' residual (canvas pixels)."""

    links: int
    mean_inliers: float
    rms_px: float

    def as_record(self) -> dict[str, object]:
        return {"links": self.links, "meanInliers": round(self.mean_inliers, 1), "rmsPx": round(self.rms_px, 2)}


@dataclass(frozen=True)
class Stitched:
    """A series' parts joined on one canvas: how (`model.STITCH_METHODS`), how many parts and which were left out."""

    canvas: UInt8Array | None
    method: str
    parts: int
    left_out: tuple[tuple[str, str], ...] = ()
    metres_per_px: float | None = None
    joins: JoinQuality | None = None
    # M20 §19: the automatic layout's summary (`help.stitched.layout`), when the picture is its proposal.
    layout: Mapping[str, object] | None = None
    # Each part's original to this canvas (`fullres`), kept beside `stitched.tif` so the map is warped from the originals.
    record: fullres.Recorded | None = None
    # Grid detection uses grey pixels even when its original sheets are in colour.
    colour: bool = False

    @property
    def joined(self) -> int:
        return max(0, self.parts - len(self.left_out))


def _left_out(found: Sequence[tuple[str, str]]) -> list[dict[str, str]]:
    return [{"name": name[:NAME_MAX], "reason": reason} for name, reason in found[:LEFT_OUT_MAX]]


def _known(stitched: Stitched) -> None:
    """ValueError for a method or a left-out reason the server's schema does not list (`model`, the shared contract)."""
    if stitched.method not in model.STITCH_METHODS:
        raise ValueError(f"unknown stitch method {stitched.method!r}")
    unknown = {reason for _name, reason in stitched.left_out} - set(model.LEFT_OUT_REASONS)
    if unknown:
        raise ValueError(f"unknown left-out reasons {sorted(unknown)}")


def _measures(stitched: Stitched, factor: float) -> dict[str, object]:
    """What only some pictures have: the ground scale (a grid's mosaic) and the joins' quality."""
    scale = {} if stitched.metres_per_px is None else {"metresPerPx": round(stitched.metres_per_px / factor, 4)}
    joins = {} if stitched.joins is None else {"joins": stitched.joins.as_record()}
    layout = {} if stitched.layout is None else {"layout": dict(stitched.layout)}
    return {**scale, **joins, **layout}


def fits(size: tuple[int, int]) -> None:
    """StepFailedError(`stitchedTooLarge`) for a picture wider or taller than `MAX_PX` (GDAL's raster limit). Raised before the
    picture is rendered or published, so the job ends with what to do, never with a refused write. The 1911-1914 cadastral plan's
    real mosaic is about 130,000 px wide at full resolution: a legitimate size, once refused by a 100,000 px cap (2026-12-07)."""
    width, height = size
    if max(width, height) > MAX_PX:
        params = {"width": width, "height": height, "max": MAX_PX}
        raise StepFailedError(Errors.STITCHED_TOO_LARGE, f"the stitched picture is {width} x {height} px, over {MAX_PX} px", params)


def _area(quad: numpy.ndarray) -> float:
    x, y = quad[:, 0], quad[:, 1]
    return abs(float(numpy.dot(x, numpy.roll(y, 1)) - numpy.dot(y, numpy.roll(x, 1)))) / 2


def together(record: fullres.Recorded, size: tuple[int, int]) -> None:
    """StepFailedError(`stitchedTooLarge`) when the parts cover under `COVERAGE_MIN` of their canvas: the layout put some of them
    far apart (`size`: the native picture's width and height, named in the message). Raised before anything is rendered."""
    canvas = max(1, record.size[0] * record.size[1])
    covered = sum(_area(part.quad()) for part in record.parts)
    if covered / canvas < COVERAGE_MIN:
        width, height = size
        params = {"width": width, "height": height, "max": MAX_PX}
        found = f"the parts cover {covered / canvas:.2%} of a {width} x {height} px picture"
        raise StepFailedError(Errors.STITCHED_TOO_LARGE, found, params)


def _linked(written: Path, target: Path) -> Path:
    """A canvas already written (an assembled series': `maps._assembled`) kept as the stitched picture by a second name, not encoded
    a second time (reports/resource-audit.md: a 600 MB write, twice)."""
    target.unlink(missing_ok=True)
    target.hardlink_to(written)
    return target


def publish_single(ctx: JobContext, original: Path) -> dict[str, object]:
    """Stream the sheet to a tiled TIFF. Suggested junctions are already expressed in original pixels."""
    kept = tiled_copy(original, ctx.local("single-sheet.tif"))
    return publish_stitched(ctx, Stitched(None, "single", 1), written=kept)


def _available(canvas: Path | None) -> Path | None:
    """A layout may supply only a sidecar hint, with no raster at that path."""
    return canvas if canvas is not None and canvas.is_file() else None


def _parts(stitched: Stitched, written: Path | None) -> fullres.Recorded | None:
    return stitched.record or (fullres.read_parts(written) if written is not None else None)


def _native(ctx: JobContext, stitched: Stitched, written: Path | None) -> tuple[Path, float]:
    target = ctx.local(STITCHED)
    fullres.sidecar(target).unlink(missing_ok=True)
    parts = _parts(stitched, written)
    if parts is not None and parts.parts:
        size = native_canvas.planned_size(parts)
        fits(size)
        together(parts, size)
        colour = _colour(stitched)
        scratch.require_room(ctx.workdir, native_canvas.planned_bytes(parts, colour))
        return target, native_canvas.render(target, parts, colour)
    return _unplaced(stitched, written, target), 1.0


def _colour(stitched: Stitched) -> bool:
    return stitched.colour or (stitched.canvas is not None and stitched.canvas.ndim == RGB)


def _unplaced(stitched: Stitched, written: Path | None, target: Path) -> Path:
    """No placed sheets: the written picture as it is, or the in-memory canvas."""
    if written is not None:
        return _linked(written, target)
    if stitched.canvas is None:
        raise ValueError("the stitched picture needs a raster or placed sheets")
    return assemble.write_canvas(target, stitched.canvas)


def retain_placed(ctx: JobContext, picture: Path, colour: bool) -> None:
    """Keep the source of an automatically placed archive with the version, in the saved scan coordinate system."""
    parts = fullres.read_parts(picture)
    target = ctx.local(STITCHED)
    if parts is not None and parts.parts:
        scratch.require_room(ctx.workdir, native_canvas.planned_bytes(parts, colour))
        native_canvas.render(target, parts, colour)
        fullres.keep_for_version(ctx, target)
        sheets_io.list_stitched(ctx, target)
    else:
        tiled_copy(picture, target)
    ctx.publish(target, ctx.work_file(STITCHED), "image/tiff")
    scan = publish_scan(ctx, _linked(target, ctx.local("scan.tif")))
    ctx.update_version({"scan": scan.as_record()})


def publish_stitched(ctx: JobContext, stitched: Stitched, written: Path | None = None, canvas: Path | None = None) -> dict[str, object]:
    """The canvas kept with the job's files, its preview with the version's; the record `help.stitched` keeps.

    A method the server's schema does not know is refused here, before any file is published: the worker's write would be refused
    after minutes of work (`overview`, harti.zip 1895, lesson 569).
    """
    _known(stitched)
    kept, factor = _native(ctx, stitched, written or _available(canvas))
    found = raster_info(kept)
    fits((found.width, found.height))
    ctx.publish(kept, ctx.work_file(STITCHED), "image/tiff")
    sidecar = fullres.sidecar(kept)
    if sidecar.is_file():
        fullres.keep_for_version(ctx, kept)
        sheets_io.list_stitched(ctx, kept)
        ctx.publish(sidecar, ctx.work_file(sidecar.name), "application/json")
    small, (width, height) = scan_preview(kept)
    scale = small.shape[1] / width if width >= height else small.shape[0] / height
    preview = ctx.publish(write_jpeg(ctx.local(PREVIEW), small, PREVIEW_QUALITY), ctx.version_file(PREVIEW), "image/jpeg")
    record: dict[str, object] = {
        "previewPath": preview.path,
        "previewScale": round(scale, 6),
        "width": width,
        "height": height,
        "method": stitched.method,
        "parts": stitched.parts,
        "joined": stitched.joined,
        "leftOut": _left_out(stitched.left_out),
        "leftOutCount": len(stitched.left_out),
    }
    record.update(keep_picture(ctx, kept, PREVIEW_PX))
    record.update(_measures(stitched, factor))
    ctx.log.info(f"stitched {stitched.joined} of {stitched.parts} parts into one {width} x {height} picture for a person", ctx.step)
    for_georeferencer(ctx, kept, factor)
    return record


def _moved(pair: object, factor: float, size: tuple[int, int]) -> dict[str, object] | None:
    """One suggested pair with its pixel in the scan's pixels; None when it is no pair or falls outside the scan."""
    record = _mapping(pair)
    pixel = _mapping(record.get("pixel"))
    if not pixel:
        return None
    x, y = float(str(pixel["x"])) * factor, float(str(pixel["y"])) * factor
    return {**record, "pixel": {"x": round(x, 2), "y": round(y, 2)}} if _inside(x, y, size) else None


def _mapping(value: object) -> Mapping[str, object]:
    return value if isinstance(value, Mapping) else {}


def _inside(x: float, y: float, size: tuple[int, int]) -> bool:
    return 0 <= x < size[0] and 0 <= y < size[1]


def in_scan(suggested: Mapping[str, object], factor: float, size: tuple[int, int]) -> dict[str, object]:
    """The version's suggestions with each pair's pixel in the scan's pixels (`factor` scan pixels per suggested pixel, `size` the
    scan's width and height); a pair that falls outside the scan is dropped (1895, 2026-11-12: 26 pairs past the 8192-px scan's edge
    put it 10 to 27 km away)."""
    kept = _kept(suggested.get("pairs"), factor, size)
    tiles = _mapping(suggested.get("tiles"))
    matched = {"tiles": {**tiles, "matched": len(kept)}} if tiles else {}
    return {**suggested, **matched, "pairs": kept}


def _kept(found: object, factor: float, size: tuple[int, int]) -> list[dict[str, object]]:
    moved = [_moved(pair, factor, size) for pair in (found if isinstance(found, list) else [])]
    return [pair for pair in moved if pair is not None]


def _suggested(ctx: JobContext) -> Mapping[str, object] | None:
    found = (ctx.services.store.get(ctx.version_path()) or {}).get("suggestions")
    return found if isinstance(found, Mapping) else None


def for_georeferencer(ctx: JobContext, local: Path, pairs_scale: float = 1.0) -> None:
    """Publish the native raster and its bounded browser derivatives, with suggestions in scan coordinates."""
    scan = publish_scan(ctx, _linked(local, ctx.local("scan.tif")))
    fields: dict[str, object] = {"scan": scan.as_record()}
    suggested = _suggested(ctx)
    if suggested is not None:
        fields["suggestions"] = in_scan(suggested, pairs_scale, (scan.width, scan.height))
    window = city_window(ctx)
    features = None if window is None else osm_features_cached(ctx, window)
    if window is not None and features is not None:
        grid = Grid.over(window, window_resolution(window, REFERENCE_PX))
        image = write_png(ctx.local("reference-osm.png"), osm_overlay(draw(features, grid)))
        path = ctx.publish(image, ctx.version_file("reference-osm.png"), "image/png").path
        fields["reference"] = ReferenceInfo(window.bounds(), path).as_record()
    ctx.update_version(fields)


def wait_stitched(ctx: JobContext, stitched: Stitched, reason: str, note: str, canvas: Path | None = None) -> Waiting:
    """The version waits for a person with its stitched picture to place (`canvas`: the picture's canvas, whose parts record is kept
    beside it, so the owner's pairs warp the originals and never a record of an older layout; lesson of 2026-11-24)."""
    return wait_for_help(ctx, reason, note, stitched=publish_stitched(ctx, stitched, canvas=canvas))
