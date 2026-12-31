"""A part through GDAL: its scan staged, its map or its nodes attached, warped clipped to the window (M8-join-interfaces.md §3).

A part shows what its layer shows: its scan read through its own map (`steps/warp.py` `attached`): a thin-plate spline through its
points, or, over terrain (M15), its RPC over the heights it carries. A part's nodes carry a seam's field: for a part through points they
pair scan pixels with places; a part over terrain is first read through its RPC onto the level's grid, and its nodes pair that grid's
pixels (`ground_grid`, at `FINE_ZOOM`, moved to each level's grid: `regridded`) with places, so the spline between them carries the
smooth field alone and never the relief, which no spread of nodes holds (A001: 11 m RMS through 17 x 17). Warps stay memory-bounded
(`rasters.warp_memory_mb`) and stop with the run (`gdal_progress`). A scan is staged only while it is warped, or while a seam it lies on is
measured: on Cloud Run the scratch folder is memory.

The merge warps each part at full resolution (`Warper.full`): a part placed on its working copy (an archive single map's copy is at
most `LARGEST_WORKING_PX` long) is warped from its original on the computer that holds the archive, its points and nodes scaled from
the copy's pixels to the original's, as a single map's `regeoref` does (`steps/warp.py` `full_resolution`); GDAL's block cache is held
to `fullres.CACHE_BYTES` and the warp reads window by window. An original that is gone or unreadable leaves the stored copy warped;
the job's log names which one each part used. Align and its previews stay on the copy: they only measure the seams.

The full-resolution warp covers the part's own ground only (`footprint`), placed in an empty frame of the whole window (`framed`): a
sheet is about a hundredth of a city, and warping the empty rest took 25 minutes a sheet (the 1990 plan's 48 sheets, 2026-12-31).
An original's ground is warped once into a file, which the merge's many reads then share (`join/ground_file.py`).
"""

import math
import uuid
from collections.abc import Callable, Iterator, Sequence
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Final

import numpy
import numpy.typing

from hcm_pipeline.documents import GeorefInfo
from hcm_pipeline.geo import FloatArray, Grid, MercatorBox, to_mercator, zoom_resolution
from hcm_pipeline.images import as_uint8
from hcm_pipeline.jobs import JobContext, StepFailedError
from hcm_pipeline.join.canvas import (
    COARSE_ZOOM,
    COLOUR_BANDS,
    FINE_ZOOM,
    RGB,
    TONE_ZOOM,
    DatasetSource,
    PixelBox,
    Raster,
    level_grid,
    luma,
    spilled,
)
from hcm_pipeline.join.correction import BaseTransform, Mapping, Node
from hcm_pipeline.join.ground_file import ground_target
from hcm_pipeline.join.mosaic import mosaic_raster
from hcm_pipeline.join.plan import Part
from hcm_pipeline.join.room import out_of_room
from hcm_pipeline.placing.fullres import CACHE_BYTES
from hcm_pipeline.placing.original import version_original
from hcm_pipeline.raster import gdal
from hcm_pipeline.rasters import WEB_MERCATOR, driver_of, srs_wkt, warp_memory_mb
from hcm_pipeline.steps.common import gdal_step
from hcm_pipeline.steps.warp import attached, cutline, rendered_points, scaled, scan_size

FLAT_GROUND: Final = 0.0
DST_SRS: Final = "DST_SRS=EPSG:3857"
FORWARD: Final = 0
REVERSE: Final = 1
TPS_METHOD: Final = ("METHOD=GCP_TPS",)
# A footprint comes from the forward transform and a warp reads through the reverse one (`join/correction.py`): on a panoramic frame
# they differ by tens of metres.
FOOTPRINT_MARGIN_M: Final = 200.0
FOOTPRINT_MARGIN_SHARE: Final = 0.05


def _snapped(low: float, high: float, cell: float, size: int) -> tuple[int, int]:
    """`low` to `high` grown to whole cells and held to a side of `size` pixels."""
    return max(0, round(math.floor(low / cell) * cell)), min(size, round(math.ceil(high / cell) * cell))


def footprint(source: Path, grid: Grid, method: dict[str, object]) -> PixelBox:
    """The pixels of `grid` the source can reach, with a margin, on whole cells of the coarsest level (so its averages keep the
    window's cells); the whole grid when it reaches none, which then warps to nothing as before."""
    dataset = gdal.Warp("", str(source), format="VRT", dstSRS="EPSG:3857", **method)
    left, across, _, top, _, down = dataset.GetGeoTransform()
    width, height = dataset.RasterXSize * across, -dataset.RasterYSize * down
    dataset.Close()
    margin = FOOTPRINT_MARGIN_M + FOOTPRINT_MARGIN_SHARE * max(width, height)
    cell = zoom_resolution(TONE_ZOOM) / grid.resolution
    west, north = left - margin - grid.left, grid.top - top - margin
    east, south = west + width + 2 * margin, north + height + 2 * margin
    x0, x1 = _snapped(west / grid.resolution, east / grid.resolution, cell, grid.width)
    y0, y1 = _snapped(north / grid.resolution, south / grid.resolution, cell, grid.height)
    return PixelBox(x0, y0, x1, y1) if x1 > x0 and y1 > y0 else PixelBox(0, 0, grid.width, grid.height)


def _over(grid: Grid, box: PixelBox) -> Grid:
    width, height = box.size
    return Grid(grid.left + box.x0 * grid.resolution, grid.top - box.y0 * grid.resolution, grid.resolution, width, height)


def framed(file: Path, box: PixelBox, grid: Grid, target: Path) -> Path:
    """`file`, warped over `box`, as a VRT of the whole `grid`: no data outside the box, and nothing is read there."""
    gdal.Translate(str(target), str(file), format="VRT", srcWin=[-box.x0, -box.y0, grid.width, grid.height]).Close()
    return target


def node_source(scan: Path, nodes: Sequence[Node], target: Path) -> Path:
    """A VRT of the scan carrying the nodes (their targets in EPSG:3857 metres)."""
    gcps = [gdal.GCP(x, y, FLAT_GROUND, u, v) for u, v, x, y in nodes]
    gdal.Translate(str(target), str(scan), format="VRT", GCPs=gcps, outputSRS="EPSG:3857").Close()
    return target


def _mapping(transformer: gdal.Transformer, to_source: int) -> Mapping:
    def apply(a: FloatArray, b: FloatArray) -> tuple[FloatArray, FloatArray, numpy.typing.NDArray[numpy.bool_]]:
        points, good = transformer.TransformPoints(to_source, numpy.column_stack((a, b)).tolist())
        found = numpy.array(points, numpy.float64).reshape(-1, 3)
        return found[:, 0], found[:, 1], numpy.array(good, numpy.bool_)

    return apply


def _transformer(gcps: Sequence[gdal.GCP], size: tuple[int, int], method: Sequence[str]) -> gdal.Transformer:
    """GDAL's transformer of these points. It reads no pixel, so a band-less dataset holds them and no scan is fetched for it."""
    dataset = driver_of("MEM").Create("", size[0], size[1], 0)
    dataset.SetGCPs(list(gcps), srs_wkt(WEB_MERCATOR))
    return gdal.Transformer(dataset, None, [*method, DST_SRS])


def base_transform(georef: GeorefInfo, size: tuple[int, int]) -> BaseTransform:
    """GDAL's own transforms of the points the part renders through (`rendered_points`), pixel to EPSG:3857 and back: the very ones
    a warp through them uses."""
    gcps = [gdal.GCP(x, y, FLAT_GROUND, column, row) for x, y, column, row in rendered_points(georef, size)]
    transformer = _transformer(gcps, size, TPS_METHOD)
    return BaseTransform(_mapping(transformer, FORWARD), _mapping(transformer, REVERSE), _anchors(georef))


def ground_grid(part: Part, box: MercatorBox) -> Grid | None:
    """The grid a part over terrain is read on and its nodes are placed on (module docstring); None for a part through points."""
    return None if part.georef.terrain is None else level_grid(box, FINE_ZOOM)


def _grid_mapping(grid: Grid, to_pixel: bool) -> Mapping:
    def apply(a: FloatArray, b: FloatArray) -> tuple[FloatArray, FloatArray, numpy.typing.NDArray[numpy.bool_]]:
        x, y = grid.to_pixel(a, b) if to_pixel else grid.to_mercator(a, b)
        return x, y, numpy.ones(len(a), numpy.bool_)

    return apply


def part_transform(part: Part, box: MercatorBox) -> BaseTransform:
    """The part's own transform in its nodes' pixels: its points' (`base_transform`), or over terrain its ground grid's."""
    grid = ground_grid(part, box)
    if grid is None:
        return base_transform(part.georef, (part.scan.width, part.scan.height))
    return BaseTransform(_grid_mapping(grid, False), _grid_mapping(grid, True))


def part_size(part: Part, box: MercatorBox) -> tuple[int, int]:
    """The size of the pixels the part's nodes are placed on."""
    grid = ground_grid(part, box)
    return (part.scan.width, part.scan.height) if grid is None else (grid.width, grid.height)


def on_ground(scan: Path, georef: GeorefInfo, grid: Grid, local: Callable[[str], Path]) -> Path:
    """The scan read through its map onto `grid` (a warped VRT: only what is read is warped)."""
    found = attached(scan, georef, local)
    box, target = grid.box(), local(f"ground-{grid.resolution:.4f}.vrt")
    bounds = (box.left, box.bottom, box.right, box.top)
    options = {"format": "VRT", "dstSRS": "EPSG:3857", "outputBounds": bounds, "width": grid.width, "height": grid.height}
    gdal.Warp(str(target), str(found.source), resampleAlg="bilinear", dstAlpha=True, **options, **found.method).Close()
    return target


def regridded(nodes: Sequence[Node], reference: Grid, grid: Grid) -> tuple[Node, ...]:
    """Nodes placed on `reference`'s pixels moved to `grid`'s, the places unchanged."""
    values = numpy.array(nodes, numpy.float64).reshape(-1, 4)
    column, row = grid.to_pixel(*reference.to_mercator(values[:, 0], values[:, 1]))
    return tuple(zip(column.tolist(), row.tolist(), values[:, 2].tolist(), values[:, 3].tolist(), strict=True))


def _anchors(georef: GeorefInfo) -> tuple[tuple[float, float], ...]:
    """A thin-plate part's own points: no grid of samples holds what a spline through them holds."""
    if georef.transform != "tps":
        return ()
    return tuple(to_mercator(gcp.lng, gcp.lat) for gcp in georef.gcps if gcp.enabled)


def node_reverse(nodes: Sequence[Node], size: tuple[int, int]) -> Mapping:
    """What a warp through the nodes runs on: a place to the pixel it reads there."""
    gcps = [gdal.GCP(x, y, FLAT_GROUND, u, v) for u, v, x, y in nodes]
    return _mapping(_transformer(gcps, size, TPS_METHOD), REVERSE)


@dataclass(frozen=True)
class Sharpest:
    """What a part is warped from in the merge: its picture, and its map and nodes in that picture's pixels."""

    picture: Path
    georef: GeorefInfo
    nodes: tuple[Node, ...]
    # The original's tiled copy is the merge's own scratch file, deleted once warped; the staged copy is released as before.
    original: bool = False


@dataclass
class Warper:
    """A join's warps of its parts over one box."""

    ctx: JobContext
    box: MercatorBox

    def _bounds(self) -> tuple[float, float, float, float]:
        return self.box.left, self.box.bottom, self.box.right, self.box.top

    def _options(self, part: Part, grid: Grid, method: dict[str, object]) -> dict[str, object]:
        ring = cutline(part.version, self.ctx.local(f"{part.version.id}-crop.geojson"))
        clipped = {key: value for key, value in ring.items() if key != "cropToCutline"}
        return {
            "outputBounds": self._bounds(),
            "dstSRS": "EPSG:3857",
            "xRes": grid.resolution,
            "yRes": grid.resolution,
            "resampleAlg": "bilinear",
            "dstAlpha": True,
            "warpMemoryLimit": warp_memory_mb(),
            **method,
            **clipped,
        }

    def _scan(self, part: Part) -> Path:
        try:
            suffix = Path(part.scan.path).suffix
            name = f"{part.version.id}-scan{suffix}"
            cached = self.ctx.local(name).with_suffix(".mbtiles")
            if suffix == ".pmtiles" and cached.exists():
                return cached
            path = self.ctx.stage(part.scan.path, name)
            return mosaic_raster(path) if suffix == ".pmtiles" else path
        except OSError as error:
            raise out_of_room(self.ctx.workdir, part.entity_id, part.scan.width * part.scan.height, error) from error

    def release(self, part: Part) -> None:
        self.ctx.unstage(part.scan.path)

    def full(self, part: Part, nodes: Sequence[Node]) -> Sharpest:
        """What the merge warps (module docstring): the part's original with its points and nodes scaled to it, else its stored copy;
        the choice logged per part."""
        if part.georef.method == "embedded":
            self.ctx.log.info(f"reusing the published mosaic {part.version.id}", self.ctx.step)
            return Sharpest(self._scan(part), part.georef, ())
        original = self._original(part)
        if original is None:
            longest = max(part.scan.width, part.scan.height)
            self.ctx.log.info(f"part {part.entity_id} warped on its {longest} px copy (original missing)", self.ctx.step)
            return Sharpest(self._scan(part), part.georef, tuple(nodes))
        width, height = scan_size(original)
        sx, sy = width / part.scan.width, height / part.scan.height
        self.ctx.log.info(f"part {part.entity_id} warped on the original, {width} x {height} px", self.ctx.step)
        moved = tuple((u * sx, v * sy, x, y) for u, v, x, y in nodes)
        return Sharpest(original, scaled(part.georef, sx, sy), moved, original=True)

    def _original(self, part: Part) -> Path | None:
        """`version_original` of a frame placed by points on flat ground, or None when reading it fails: the merge never fails on
        an original."""
        if part.georef.method != "gcps" or part.georef.terrain is not None:
            return None
        try:
            return version_original(self.ctx, part.version)
        except (StepFailedError, RuntimeError) as error:
            self.ctx.log.warn(f"the original of part {part.entity_id} could not be read ({error})", self.ctx.step)
            return None

    def _picture(self, part: Part, sharpest: Sharpest | None) -> tuple[Path, GeorefInfo]:
        """The picture to warp with its own points: the staged scan, or `sharpest`'s."""
        if sharpest is None:
            return self._scan(part), part.georef
        return sharpest.picture, sharpest.georef

    def attached(
        self, part: Part, grid: Grid, nodes: Sequence[Node] = (), sharpest: Sharpest | None = None
    ) -> tuple[Path, dict[str, object]]:
        """The staged scan (or `sharpest`'s picture) as a VRT with its own map, or with its nodes (a thin-plate warp); a part over
        terrain with nodes is read onto `grid` first, its nodes moved to that grid."""
        scan, georef = self._picture(part, sharpest)

        def local(name: str) -> Path:
            return self.ctx.local(f"{part.version.id}-{name}")

        if georef.method == "embedded":
            return scan, {}
        reference = ground_grid(part, self.box)
        if not nodes:
            found = gdal_step(self.ctx, lambda: attached(scan, georef, local), "attach the map")
            return found.source, found.method
        if reference is None:
            return gdal_step(self.ctx, lambda: node_source(scan, nodes, local("nodes.vrt")), "attach the nodes"), {"tps": True}
        ground = gdal_step(self.ctx, lambda: on_ground(scan, part.georef, grid, local), "read the frame over its terrain")
        moved = regridded(nodes, reference, grid)
        return gdal_step(self.ctx, lambda: node_source(ground, moved, local("nodes.vrt")), "attach the nodes"), {"tps": True}

    def preview(self, part: Part, nodes: Sequence[Node] = ()) -> Raster:
        """The part on the coarse level, in memory; its scan is released."""
        grid = level_grid(self.box, COARSE_ZOOM)
        source, method = self.attached(part, grid, nodes)
        options = {**self._options(part, grid, method), "format": "MEM", "callback": self.ctx.flags.gdal_progress}

        def work() -> Raster:
            dataset = gdal.Warp("", str(source), **options)
            # The alpha is the last band: a colour part's second band is its green (bug of 2026-11-22).
            alpha = as_uint8(dataset.GetRasterBand(dataset.RasterCount).ReadAsArray())
            bands = [as_uint8(dataset.GetRasterBand(index).ReadAsArray()) for index in range(1, min(dataset.RasterCount, COLOUR_BANDS))]
            grey = luma(numpy.dstack(bands)) if len(bands) == RGB else bands[0]
            dataset.Close()
            # Kept in scratch files, each under a new name: a rewarped preview must not overwrite the one still judged against.
            name = f"{part.version.id}-preview-{uuid.uuid4().hex}"
            kept_grey = as_uint8(spilled(self.ctx.local(f"{name}-grey.npy"), grey))
            return Raster(grid, kept_grey, as_uint8(spilled(self.ctx.local(f"{name}-alpha.npy"), alpha)))

        raster = gdal_step(self.ctx, work, "warp a frame's preview")
        self.release(part)
        return raster

    def fine(self, part: Part) -> DatasetSource:
        """The part on the fine level as a warped VRT: only the tiles read are warped."""
        grid = level_grid(self.box, FINE_ZOOM)
        source, method = self.attached(part, grid)
        target = self.ctx.local(f"{part.version.id}-fine.vrt")
        options = {**self._options(part, grid, method), "format": "VRT"}
        gdal_step(self.ctx, lambda: gdal.Warp(str(target), str(source), **options).Close(), "prepare a frame's fine level")
        return gdal_step(self.ctx, lambda: DatasetSource(target), "open a frame's fine level")

    @contextmanager
    def rendered(self, part: Part, nodes: Sequence[Node], grid: Grid) -> Iterator[tuple[Path, int]]:
        """Keep the original alive while GDAL reads windows of its warped VRT."""
        sharpest = self.full(part, nodes)
        previous = gdal.GetCacheMax()
        target = self.ctx.local(f"{part.version.id}-warped.vrt")
        own = self.ctx.local(f"{part.version.id}-own.vrt")
        try:
            gdal.SetCacheMax(CACHE_BYTES)
            source, method = self.attached(part, grid, sharpest.nodes, sharpest)
            box = gdal_step(self.ctx, lambda: footprint(source, grid, method), "find a frame's ground")
            ground = _over(grid, box)
            own, output = ground_target(own.parent, own.stem, ground, sharpest.original)
            edge = ground.box()
            bounds = (edge.left, edge.bottom, edge.right, edge.top)
            stop = {"callback": self.ctx.flags.gdal_progress}
            options = {**self._options(part, grid, method), "outputBounds": bounds, **output, **stop}
            gdal_step(self.ctx, lambda: gdal.Warp(str(own), str(source), **options).Close(), "warp a frame")
            gdal_step(self.ctx, lambda: framed(own, box, grid, target), "place a frame in the window")
            yield target, sharpest.picture.stat().st_size
        finally:
            target.unlink(missing_ok=True)
            own.unlink(missing_ok=True)
            gdal.SetCacheMax(previous)
            self.done_with(part, sharpest)

    def done_with(self, part: Part, sharpest: Sharpest) -> None:
        """The staged copy released and the original's tiled copy deleted: the scratch folder may be memory."""
        self.release(part)
        if sharpest.original:
            sharpest.picture.unlink(missing_ok=True)
