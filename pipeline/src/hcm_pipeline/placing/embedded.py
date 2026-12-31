"""Class a: a file that already carries its georeference (docs/research/M20-import-local.md §3 a).

1. Its coordinate system: the file's own (GeoTIFF keys, GCPs with theirs), or a `.prj` beside its world file. A world file with no
   `.prj` is tried in each candidate system (Stereo 70, EPSG:3844; the city's UTM zone; EPSG:3857; EPSG:4326) and kept when exactly
   one puts the file's centre in the city's window; none or several wait for a person, who names it (`low-confidence`).
2. Stereo 70 goes through PROJ's own transformation (1 to 3 m); the official TransDatRO grid is used only if PROJ-data ships it
   (UNVERIFIED).
3. Warped to EPSG:3857 at the series' resolution (nearest for line art, bilinear otherwise), an alpha band last. No matching.
4. A ruler, not a fit: its drawn lines are matched against OpenStreetMap's tile by tile (`linematch`; junction agreement missed the
   160 to 250 m the PDT sheets' index corners are off, finding of 2026-11-24). Only a shift enough clear tiles agree on counts (tiles of
   an aerial photo that stand out nowhere are no disagreement); the junction checks still give the report's figure. Within
   `RULER_LIMIT_M` it behaves as a fit; a larger one waits for a person in Help calibrate ("disagrees with OpenStreetMap by N m") with
   the file's own lattice moved by the tiles' affine correction as suggestions, and never publishes on its own. Without
   OpenStreetMap, the report carries no figure (and the approval waits for a look).
5. Shown in the georeferencer (finding of 2026-11-22, LESSONS 759: it opened with "Placed sheet by sheet, so no single picture"): the
   file's pixels are the version's `scan` at native resolution beside the city's OpenStreetMap lines, a plain full-size copy
   is the series' `stitched.tif`, and a lattice of `LATTICE` x `LATTICE` pairs from the file's own georeference are its suggestions,
   so the owner's points refine or replace it (`placing/owner.py` warps by them instead). A file over `MAX_SCAN_PIXELS` a side (a
   city's 1:500 plan is 561,000 px wide) is shown shrunk to it; its layer is still warped from the file itself, at full resolution.
"""

import math
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Final, NamedTuple

import numpy

from hcm_pipeline.contract import MAX_SCAN_PIXELS
from hcm_pipeline.geo import Grid, MercatorBox
from hcm_pipeline.jobs import JobContext, StepResult
from hcm_pipeline.placing import linematch
from hcm_pipeline.placing.checks import Checked, checked
from hcm_pipeline.placing.fine import CHECK_RATIO, nearest
from hcm_pipeline.placing.output import Placement, finish, suggestions, wait_for_help
from hcm_pipeline.placing.raster_io import Pair, normalised
from hcm_pipeline.placing.reference import city_window, osm_reference
from hcm_pipeline.placing.series import SeriesJob, series_of
from hcm_pipeline.placing.stitched import STITCHED, for_georeferencer
from hcm_pipeline.placing.streets import Network, street_network
from hcm_pipeline.raster import gdal, osr
from hcm_pipeline.rasters import GTIFF_OPTIONS, WEB_MERCATOR, WGS84, open_raster, srs_wkt, warp_memory_mb

STEREO_70: Final = 3844
UTM_NORTH: Final = 32600
RULER_LIMIT_M: Final = 15.0
RULER_PX: Final = 3000
NEIGHBOURS: Final = 2
# The file's own georeference offered to the georeferencer as this many pairs a side.
LATTICE: Final = 3
# Suggestions from a corrected georeference are unproven: medium, never "high" (AUTO_GCP_MIN_CONFIDENCE 0.6).
CORRECTED_SCORE: Final = 0.55
NO_SYSTEM: Final = "This file's world file has no .prj and its coordinate system could not be told: name it in the report."
NO_WINDOW: Final = "The city has no bounds to check this file against: set them in Settings, then retry."


def candidates(longitude: float) -> tuple[int, ...]:
    """The systems a world file with no `.prj` may be in: Stereo 70, the UTM zone of `longitude`, Web Mercator, WGS84."""
    return STEREO_70, UTM_NORTH + int((longitude + 180) // 6) + 1, WEB_MERCATOR, WGS84


GeoTransform = tuple[float, float, float, float, float, float]
WORLD_SUFFIXES: Final = (".tfw", ".tifw", ".jgw", ".jpgw", ".pgw", ".pngw", ".wld")
WORLD_LINES: Final = 6


def _world_numbers(text: str) -> list[float] | None:
    try:
        numbers = [float(line) for line in text.split()]
    except ValueError:
        return None
    return numbers if len(numbers) == WORLD_LINES else None


def _world_text(path: Path) -> str:
    """The first world file beside `path`, read; empty when there is none."""
    found = [candidate for candidate in (path.with_suffix(suffix) for suffix in WORLD_SUFFIXES) if candidate.is_file()]
    return found[0].read_text(encoding="utf-8", errors="replace") if found else ""


def world_file(path: Path) -> GeoTransform | None:
    """The geotransform a world file beside `path` states (its six lines name the centre of the top-left pixel), or None. GDAL is
    never asked to find it: the pipeline opens files without listing their folder (`GDAL_DISABLE_READDIR_ON_OPEN`)."""
    numbers = _world_numbers(_world_text(path))
    if numbers is None:
        return None
    a, d, b, e, c, f = numbers
    return c - a / 2 - b / 2, a, b, f - d / 2 - e / 2, d, e


def transform_of(path: Path) -> GeoTransform | None:
    """The file's own geotransform, else its world file's."""
    return _own(path) or world_file(path)


def _size(path: Path) -> tuple[int, int]:
    dataset = open_raster(path)
    size = dataset.RasterXSize, dataset.RasterYSize
    dataset.Close()
    return size


def _at(transform: GeoTransform, x: float, y: float) -> tuple[float, float]:
    return transform[0] + transform[1] * x + transform[2] * y, transform[3] + transform[4] * x + transform[5] * y


def _centre(path: Path) -> tuple[float, float] | None:
    transform = transform_of(path)
    width, height = _size(path)
    return None if transform is None else _at(transform, width / 2, height / 2)


def _lands(epsg: int, centre: tuple[float, float], window: MercatorBox) -> bool:
    source, target = osr.SpatialReference(), osr.SpatialReference()
    source.ImportFromEPSG(epsg)
    target.ImportFromEPSG(WEB_MERCATOR)
    for srs in (source, target):
        srs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    try:
        x, y, _ = osr.CoordinateTransformation(source, target).TransformPoint(*centre)
    except RuntimeError:
        return False
    return window.left <= x <= window.right and window.bottom <= y <= window.top


def _stated(path: Path) -> str:
    """The system the file states: its own (or its GCPs'), else its `.prj`'s; empty when it states none."""
    dataset = open_raster(path)
    own = dataset.GetProjection() or dataset.GetGCPProjection()
    dataset.Close()
    prj = path.with_suffix(".prj")
    return own or (prj.read_text(encoding="utf-8", errors="replace") if prj.is_file() else "")


def _landing(path: Path, window: MercatorBox) -> list[int]:
    centre = _centre(path)
    return [] if centre is None else [epsg for epsg in candidates(window.middle_lng) if _lands(epsg, centre, window)]


def system_of(path: Path, window: MercatorBox) -> str | None:
    """The file's coordinate system as WKT: its own, its `.prj`'s, or the one candidate that lands in the city; else None."""
    stated = _stated(path)
    if stated:
        return stated
    landing = _landing(path, window)
    return srs_wkt(landing[0]) if len(landing) == 1 else None


def _corner_gcps(path: Path) -> list[gdal.GCP]:
    """A world file's placement as four corner pairs (exact for its affine), for a file whose own tags have none."""
    transform = world_file(path)
    width, height = _size(path)
    corners = [(0.0, 0.0), (float(width), 0.0), (float(width), float(height)), (0.0, float(height))]
    return [] if transform is None else [gdal.GCP(*_at(transform, x, y), 0.0, x, y) for x, y in corners]


def _placed(path: Path, system: str) -> tuple[str, str]:
    """The file as an 8-bit VRT and that VRT placed by its world file's corners when its tags have none; the caller unlinks both."""
    vrt = normalised(path)
    placed = vrt.replace(".vrt", "-placed.vrt")
    gcps = [] if _own(path) is not None else _corner_gcps(path)
    gdal.Translate(placed, vrt, format="VRT", **({"GCPs": gcps, "outputSRS": system} if gcps else {})).Close()
    return vrt, placed


def warp_embedded(path: Path, system: str, target: Path, resolution: float | None, nearest_pixels: bool) -> Path:
    """The file warped from its own system to EPSG:3857 (by its world file's corners when its tags have no placement)."""
    vrt, placed = _placed(path, system)
    try:
        sparse = [*GTIFF_OPTIONS, "SPARSE_OK=TRUE"]
        options = {"dstAlpha": True, "creationOptions": sparse, "multithread": True, "warpMemoryLimit": warp_memory_mb()}
        if resolution is not None:
            options.update(xRes=resolution, yRes=resolution)
        resample = "near" if nearest_pixels else "bilinear"
        gdal.Warp(str(target), placed, srcSRS=system, dstSRS=srs_wkt(WEB_MERCATOR), resampleAlg=resample, **options).Close()
    finally:
        gdal.Unlink(placed)
        gdal.Unlink(vrt)
    return target


def own_pairs(path: Path, system: str, scale: float) -> list[Pair]:
    """A lattice of the file's own places: each pixel in the scan's pixels (`scale` scan pixels a file pixel) and its EPSG:3857
    place."""
    vrt, placed = _placed(path, system)
    try:
        dataset = gdal.Open(placed)
        pixels = _lattice(dataset.RasterXSize, dataset.RasterYSize)
        transformer = gdal.Transformer(dataset, None, [f"SRC_SRS={system}", f"DST_SRS={srs_wkt(WEB_MERCATOR)}"])
        places, success = transformer.TransformPoints(0, pixels)
        dataset.Close()
    finally:
        gdal.Unlink(placed)
        gdal.Unlink(vrt)
    return _pairs(pixels, places, success, scale)


def _lattice(width: int, height: int) -> list[tuple[float, float]]:
    steps = [index / (LATTICE - 1) for index in range(LATTICE)]
    return [(fx * width, fy * height) for fy in steps for fx in steps]


def _pairs(pixels: list[tuple[float, float]], places: Sequence[Sequence[float]], success: Sequence[int], scale: float) -> list[Pair]:
    """The pixels the transformer placed, as pairs in the scan's pixels."""
    found = zip(pixels, places, success, strict=True)
    return [Pair(px * scale, py * scale, place[0], place[1]) for (px, py), place, ok in found if ok]


def scan_scale(width: int, height: int) -> float:
    """The scan's pixels per file pixel: 1, or what brings a file over the largest scan side down to it."""
    return min(1.0, MAX_SCAN_PIXELS / max(width, height))


def _plain_copy(path: Path, target: Path, scale: float) -> Path:
    """The file as a plain 8-bit TIFF at `scale`, its own georeference taken off (the owner's pairs place it)."""
    width, height = _size(path)
    vrt = normalised(path)
    options = {"width": round(width * scale), "height": round(height * scale), "resampleAlg": "average"} if scale < 1.0 else {}
    try:
        gdal.Translate(str(target), vrt, format="GTiff", creationOptions=list(GTIFF_OPTIONS), **options).Close()
    finally:
        gdal.Unlink(vrt)
    dataset = gdal.Open(str(target), gdal.GA_Update)
    dataset.SetGeoTransform((0.0, 1.0, 0.0, 0.0, 0.0, 1.0))
    dataset.SetProjection("")
    dataset.Close()
    return target


def show_in_georeferencer(ctx: JobContext, path: Path, system: str | None) -> float:
    """The file as the version's scan, its plain copy as the series' picture and its own georeference as suggested pairs (none
    while its coordinate system is unknown: the owner's points place it). Returns the scan's pixels per file pixel."""
    scale = scan_scale(*_size(path))
    plain = _plain_copy(path, ctx.local(STITCHED), scale)
    ctx.publish(plain, ctx.work_file(STITCHED), "image/tiff")
    for_georeferencer(ctx, plain)
    if system is not None:
        pairs = own_pairs(path, system, scale)
        ctx.update_version(suggestions(ctx, pairs, [1.0] * len(pairs), len(pairs)))
    return scale


def corrected_pairs(path: Path, system: str, scale: float, fix: linematch.Correction) -> list[Pair]:
    """The file's own lattice with each place moved by the tiles' affine correction."""
    pairs = own_pairs(path, system, scale)
    moved = fix.apply(numpy.array([(pair.mx, pair.my) for pair in pairs], numpy.float64).reshape(-1, 2))
    return [Pair(pair.px, pair.py, float(x), float(y)) for pair, (x, y) in zip(pairs, moved, strict=True)]


def _own(path: Path) -> GeoTransform | None:
    dataset = open_raster(path)
    own = dataset.GetGeoTransform(can_return_null=True)
    dataset.Close()
    return own


def _warped_grid(warped: Path) -> tuple[Grid, numpy.ndarray]:
    """The warped file reduced to `RULER_PX` on its long side, as a grid and its grey pixels."""
    dataset = open_raster(warped)
    left, size, _, top, _, _ = dataset.GetGeoTransform()
    width, height = dataset.RasterXSize, dataset.RasterYSize
    scale = min(1.0, RULER_PX / max(width, height))
    out_w, out_h = max(1, round(width * scale)), max(1, round(height * scale))
    grey = dataset.GetRasterBand(1).ReadAsArray(0, 0, width, height, out_w, out_h, resample_alg=gdal.GRIORA_Average)
    dataset.Close()
    return Grid(left, top, size / scale, out_w, out_h), numpy.asarray(grey, numpy.uint8)


class Ruled(NamedTuple):
    """The ruler's junction checks (the report's figure), the shift the line tiles agree on in ground metres and their correction."""

    checked: Checked
    shift_m: float
    correction: linematch.Correction | None = None


def ruler(ctx: JobContext, warped: Path) -> Ruled:
    """The warped file measured against OpenStreetMap: its junctions as checks, its line tiles for the shift.

    A wrong georeference moves every line the same way, so only a correction enough clear tiles agree on counts as disagreement.
    Tiles of an aerial photo (roofs, trees, fields) stand out nowhere and never fail a correct file (the 2017 orthophotos, 2026-11-22).
    """
    grid, grey = _warped_grid(warped)
    reference = osm_reference(ctx, grid.box(), grid.resolution)
    if reference is None:
        return Ruled(Checked(None, 0, 0, 0.0, None), 0.0)
    ground = math.cos(math.radians(grid.box().bounds().middle_lat))
    network = street_network(grey)
    osm = linematch.lines_of(reference.skeleton)
    drawn = (linematch.lines_of(network.skeleton), linematch.ink_of(grey, grid.resolution))
    fix = linematch.best_of([linematch.correction(linematch.offsets(grid, lines, osm)) for lines in drawn])
    return Ruled(_junction_checks(grid, network, reference.places, ground), 0.0 if fix is None else fix.offset_m * ground, fix)


def _junction_checks(grid: Grid, network: Network, places: numpy.ndarray, ground: float) -> Checked:
    """Each clearly nearest junction of the warped file's street network against OpenStreetMap's, as a check."""
    found = network.junctions()
    if len(found) == 0 or len(places) < NEIGHBOURS:
        return Checked(None, 0, 0, 0.0, None)
    mx, my = grid.to_mercator(found[:, 0], found[:, 1])
    _index, gap = nearest(numpy.column_stack((mx, my)), places, NEIGHBOURS)
    clear = gap[:, 0] < CHECK_RATIO * gap[:, 1]
    extent = (0.0, 0.0, float(grid.width), float(grid.height))
    return checked(gap[clear, 0] * ground, found[clear], ["file"] * int(clear.sum()), extent, float("inf"))


@dataclass(frozen=True)
class Sheet:
    """The file being placed: its path, its coordinate system and the scan's pixels per file pixel."""

    path: Path
    system: str
    scale: float


def _measured(ctx: JobContext, series: SeriesJob, warped: Path, sheet: Sheet) -> StepResult:
    """The warped file measured by the ruler: a shift within the limit is placed, beyond it waits for a person with the corrected
    lattice as suggestions."""
    result, shift, fix = ruler(ctx, warped)
    if shift > RULER_LIMIT_M and fix is not None:
        pairs = corrected_pairs(sheet.path, sheet.system, sheet.scale, fix)
        note = f"The file's georeference disagrees with OpenStreetMap by {shift:.0f} m: check the corrected points offered."
        return wait_for_help(ctx, "low-confidence", note, suggestions(ctx, pairs, [CORRECTED_SCORE] * len(pairs), len(pairs)))
    placement = Placement("embedded", series.encoding, result, True, series.scale, series.paper_transparent)
    return finish(ctx, placement, warped, 1)


class EmbeddedPlacer:
    """Class a: the file's own georeference, warped and measured against OpenStreetMap."""

    def place(self, ctx: JobContext) -> StepResult:
        series = series_of(ctx)
        window = city_window(ctx)
        system = None if window is None else system_of(series.sheets[0].path, window)
        scale = show_in_georeferencer(ctx, series.sheets[0].path, system)
        if system is None:
            return wait_for_help(ctx, "low-confidence", NO_WINDOW if window is None else NO_SYSTEM)
        warped = warp_embedded(series.sheets[0].path, system, ctx.local("warped.tif"), None, series.nearest)
        return _measured(ctx, series, warped, Sheet(series.sheets[0].path, system, scale))
