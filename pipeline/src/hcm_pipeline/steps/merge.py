"""`merge`: the used frames warped and composited into `warped.tif` (docs/research/M8-join-interfaces.md §3).

Each part goes from its own `scan.tif` through its plan, one resample only, at the camera's zoom, one at a time, and is warped
twice: once for its small levels, which even out the tones (the owners give the weights), and once to be cut into the blocks it
is read for, each block composited with one block in memory as soon as its last part is cut (`join/streamed.py`). No part is
kept beyond its own pass: the scratch folder holds one scan, its VRT, the compressed mosaic and pending pieces. The result is grey and
last-band alpha like a `warp`'s, so `export` and `register` run unchanged; its alpha counts the union once, so the compute-unit
estimate is right. The report (`version.join`) names the worst frame's own checkpoint figures: **joining does not improve them**.
"""

import math
from collections.abc import Callable, Iterator, Sequence
from contextlib import contextmanager
from pathlib import Path
from typing import Final

import cv2
import numpy

from hcm_pipeline.documents import JoinReport, city_bounds
from hcm_pipeline.geo import EARTH_RADIUS_M, Grid, MercatorBox, ground_scale, zoom_resolution
from hcm_pipeline.images import UInt8Array, as_uint8
from hcm_pipeline.jobs import JobContext, StepResult
from hcm_pipeline.join.canvas import OWNER_ZOOM, TONE_ZOOM, DatasetSource, level_grid, spilled
from hcm_pipeline.join.compose import Layer, Levels, closes, half_widths, weight_of
from hcm_pipeline.join.deepest import finest_resolution
from hcm_pipeline.join.plan import OWNER_FILE, PLAN_FILE, JoinPlan, Part, PlannedSeam, read_parts, trimmed, used_parts
from hcm_pipeline.join.room import needed_to_merge, require_room, scan_sizes
from hcm_pipeline.join.seams import pair_boundary
from hcm_pipeline.join.streamed import Small, Streamed, Unread, measured, piece_peak, sweep
from hcm_pipeline.join.tone import Tone, ToneSeam, owned_most, plan_tones
from hcm_pipeline.join.warping import Warper
from hcm_pipeline.model import JoinParams
from hcm_pipeline.native_resolution import publish_warped
from hcm_pipeline.rasters import read_band
from hcm_pipeline.steps.common import gdal_step

TONE_STEP: Final = 1 << (OWNER_ZOOM - TONE_ZOOM)
COVERAGE_SAMPLE_PX: Final = 2048
PERCENT: Final = 100.0


def _tone_seams(owner: UInt8Array, seams: Sequence[PlannedSeam], cell_m: float) -> list[ToneSeam]:
    """The seams with each tone cell's ground distance from them (measured on the owner level, then taken every other cell)."""
    found = []
    for seam in seams:
        away = numpy.asarray(cv2.distanceTransform(as_uint8(~pair_boundary(owner, seam.a, seam.b)), cv2.DIST_L2, cv2.DIST_MASK_PRECISE))
        found.append(ToneSeam(seam.a, seam.b, away[::TONE_STEP, ::TONE_STEP].astype(numpy.float64) * cell_m))
    return found


def worst_figures(parts: Sequence[Part]) -> tuple[float | None, int]:
    """The worst frame's own checkpoint RMSE (unknown when any frame's is) and the lowest count: never pooled, which would flatter."""
    lowest = min(part.checkpoint_count for part in parts)
    figures = [part.checkpoint_rmse_m for part in parts]
    return (None if None in figures else max(_known(figures))), lowest


def _known(figures: Sequence[float | None]) -> list[float]:
    return [figure for figure in figures if figure is not None]


def city_part(grid: Grid, city: MercatorBox) -> tuple[int, int, int, int] | None:
    """The grid's pixels (left, top, width, height) over the city's bounds; None when it holds none of them."""
    u, v = grid.to_pixel(numpy.array([city.left, city.right]), numpy.array([city.top, city.bottom]))
    x0, y0 = max(0, int(u[0])), max(0, int(v[0]))
    width, height = min(grid.width, math.ceil(u[1])) - x0, min(grid.height, math.ceil(v[1])) - y0
    return None if width <= 0 or height <= 0 else (x0, y0, width, height)


def coverage_pct(mosaic: DatasetSource, grid: Grid, city: MercatorBox) -> float:
    """Sample the visible footprint within the configured reference rectangle, weighting each cell by its ground area."""
    part = city_part(grid, city)
    if part is None:
        return 0.0
    x0, y0, width, height = part
    scale = min(1.0, COVERAGE_SAMPLE_PX / max(width, height, 1))
    alpha = mosaic.alpha_of(x0, y0, width, height, (max(1, round(width * scale)), max(1, round(height * scale))))
    # On a sphere, a latitude band's area is proportional to the difference of sin(latitude) at its two edges.
    # In Web Mercator sin(latitude) = tanh(y / R). Clip boundary cells before counting any covered area.
    xs = grid.left + grid.resolution * numpy.linspace(x0, x0 + width, alpha.shape[1] + 1)
    ys = grid.top - grid.resolution * numpy.linspace(y0, y0 + height, alpha.shape[0] + 1)
    column_share = numpy.diff(numpy.clip(xs, city.left, city.right)) / city.width
    latitude_span = math.tanh(city.top / EARTH_RADIUS_M) - math.tanh(city.bottom / EARTH_RADIUS_M)
    row_share = -numpy.diff(numpy.tanh(numpy.clip(ys, city.bottom, city.top) / EARTH_RADIUS_M)) / latitude_span
    return min(round(float(row_share @ (alpha > 0) @ column_share) * PERCENT, 10), PERCENT)


def _read_plan(ctx: JobContext) -> tuple[JoinPlan, UInt8Array]:
    plan = JoinPlan.read(ctx.stage(ctx.work_file(PLAN_FILE), PLAN_FILE))
    return plan, as_uint8(read_band(ctx.stage(ctx.work_file(OWNER_FILE), OWNER_FILE)))


def _layers(ctx: JobContext, owner: UInt8Array, plan: JoinPlan, small: Sequence[Small], tones: Sequence[Tone]) -> list[Layer]:
    """Each part's weight, tones and cover, kept in scratch files (`spilled`): with 64 parts they would not fit in memory. Their
    pixels are read later, from the pieces the second pass cuts (`join/streamed.py`)."""
    cell_m = zoom_resolution(OWNER_ZOOM) * ground_scale(plan.box.bounds().middle_lat)
    widths = half_widths(owner, [(seam.a, seam.b, seam.report) for seam in plan.seams], cell_m)
    return [
        Layer(
            Unread(),
            Tone(tone.line, numpy.asarray(spilled(ctx.local(f"tone-{index}.npy"), tone.field), numpy.float32)),
            numpy.asarray(spilled(ctx.local(f"weight-{index}.npy"), weight_of(owner, index, widths, cell_m)), numpy.float32),
            numpy.asarray(spilled(ctx.local(f"covers-{index}.npy"), kept.covers), numpy.bool_),
            None if kept.keep is None else numpy.asarray(spilled(ctx.local(f"keep-{index}.npy"), kept.keep), numpy.float32),
        )
        for index, (kept, tone) in enumerate(zip(small, tones, strict=True))
    ]


class MergeStep:
    name = "merge"

    def run(self, ctx: JobContext) -> StepResult:
        plan, owner = _read_plan(ctx)
        parts = used_parts(read_parts(ctx), plan)
        plan, owner = trimmed(plan, parts, owner)
        sizes = scan_sizes(ctx, parts)
        require_room(ctx, max(sizes))
        warper = Warper(ctx, plan.box)
        grid = self._grid(ctx, warper, parts, plan)
        window = grid.width * grid.height

        @contextmanager
        def warp(index: int) -> Iterator[Path]:
            with warper.rendered(parts[index], plan.parts[index].nodes, grid) as (file, source_bytes):
                sizes[index] = source_bytes
                yield file

        small = []
        for index, part in enumerate(parts):
            with warp(index) as file:
                small.append(self._measured(ctx, plan, file, part.georef.method == "embedded"))
        ground = ground_scale(plan.box.bounds().middle_lat)
        anchor = 0 if parts[0].georef.method == "embedded" else owned_most(owner, len(small))
        tones = gdal_step(ctx, lambda: self._tones(owner, plan, small, ground, anchor), "even out the tones")
        layers = gdal_step(ctx, lambda: _layers(ctx, owner, plan, small, tones), "weigh the frames")
        levels = Levels(zoom_resolution(OWNER_ZOOM) / grid.resolution, zoom_resolution(TONE_ZOOM) / grid.resolution)
        streamed = Streamed(ctx.local("warped.tif"), grid, layers, levels, any(kept.colour for kept in small), self._piece_file(ctx))
        order = sweep([kept.covers for kept in small])
        require_room(ctx, needed_to_merge(sizes, window, piece_peak(streamed.needs, streamed.every, order)))
        target = gdal_step(ctx, lambda: streamed.run(order, warp, lambda done: self._tick(ctx, done)), "composite the frames")
        report = self._report(ctx, plan, parts, grid, target)
        ctx.update_version({"join": report.as_record()})
        self._log(ctx, plan, report)
        return publish_warped(ctx, target)

    def _measured(self, ctx: JobContext, plan: JoinPlan, file: Path, mosaic: bool) -> Small:
        """The first pass: a part's small levels kept, the VRT released by the caller (`join/streamed.py`)."""
        tone_grid, owner_grid = level_grid(plan.box, TONE_ZOOM), level_grid(plan.box, OWNER_ZOOM)
        cell_m = zoom_resolution(OWNER_ZOOM) * ground_scale(plan.box.bounds().middle_lat)
        return gdal_step(ctx, lambda: measured(file, tone_grid, owner_grid, cell_m, mosaic=mosaic), "measure a warped frame")

    def _piece_file(self, ctx: JobContext) -> Callable[[int, int], Path]:
        def piece(block: int, part: int) -> Path:
            return ctx.local(f"piece-{block}-{part}.tif")

        return piece

    def _grid(self, ctx: JobContext, warper: Warper, parts: Sequence[Part], plan: JoinPlan) -> Grid:
        """A camera's join at its zoom; an archive join as deep as its parts' originals hold (`join/deepest.py`)."""
        params = JoinParams.of(ctx.job.params)
        if params.sensor is not None:
            return level_grid(plan.box, params.maxzoom)
        planned = [(part, entry.nodes) for part, entry in zip(parts, plan.parts, strict=True)]
        box = plan.box
        pixel = finest_resolution(ctx, warper, planned, params.maxzoom)
        return Grid(box.left, box.top, pixel, round(box.width / pixel), round(box.height / pixel))

    def _tick(self, ctx: JobContext, done: float) -> None:
        ctx.flags.progress_within(done)
        ctx.checkpoint()

    def _tones(self, owner: UInt8Array, plan: JoinPlan, small: Sequence[Small], ground: float, anchor: int) -> list[Tone]:
        grid = level_grid(plan.box, TONE_ZOOM)
        seams = _tone_seams(owner, plan.seams, zoom_resolution(OWNER_ZOOM) * ground)
        return plan_tones([kept.tone for kept in small], seams, anchor, grid.resolution * ground)

    def _report(self, ctx: JobContext, plan: JoinPlan, parts: Sequence[Part], grid: Grid, target: Path) -> JoinReport:
        record = ctx.read(f"cities/{ctx.city}") or {}
        mosaic = DatasetSource(target)
        coverage = coverage_pct(mosaic, grid, city_bounds(record).mercator())
        mosaic.close()
        rmse, count = worst_figures(parts)
        return JoinReport(tuple(seam.report for seam in plan.seams), plan.omitted, coverage, count, plan.max_shift_m, rmse)

    def _log(self, ctx: JobContext, plan: JoinPlan, report: JoinReport) -> None:
        for seam in plan.seams:
            width = "48 m blend" if closes(seam.report) else "12 m cut"
            ctx.log.info(f"seam {seam.report.a} and {seam.report.b}: {width}", self.name)
        ctx.log.info(f"covers {report.coverage_pct:.1f} % of the city, largest shift {report.max_shift_m:.1f} m", self.name)
