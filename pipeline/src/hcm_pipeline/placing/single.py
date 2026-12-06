"""Class c: one drawn map placed by its streets (docs/research/M20-import-local.md §3 c), and the path atlases and pieces end on.

1. Prepare: a working copy (long side `WORKING_PX`), its neat line found (`frame`) and everything outside it left out.
2. Street network: the classical path (`streets`). The AI path (a `RoadSegmenter` with explicitly licensed weights) is not built: no
   candidate was verified (§3 c step 2, UNVERIFIED), so the classical path is the only one.
3. Reference: the ladder's rungs, then OpenStreetMap, over the city's bounds plus the suggestion margin.
4. Coarse placement (`coarse`): chamfer over scales and rotations, the best few placements far from each other. The scale comes from
   the map's stated scale and its scan's dpi when both are known.
5. Fine fit and checks (`fine`) on each: the one agreeing with the most junction pairs wins, refused when the runner-up agrees with
   more than half as many (M9's rival share); the reference's own error is added in quadrature.
6. Warp: the original through the agreeing pairs, at the series' resolution (`raster_io`).

A placement that does not hold never fails the job: the version waits for a person (`low-confidence`, or `no-scale` when the map's scale
was unknown too) with the best pairs as suggestions. Those pairs are scored by closeness times `UNPROVEN_SHARE`, so a placement that did
not hold is never "high". The city guard (`city_guard`): a placement whose footprint lands outside the city's own bounds or outside the
city's area (its centre within `CityArea.radius_m` of the city's centre), or whose scale is off the map's stated scale by more than
`SCALE_SLACK`, held or not, is never warped and never suggested; the version waits with `off-place` and no pairs (docs/LESSONS.md, the
1974 archive maps and the Buftea plans of 2026-12-06).
Junctions and street points within `EDGE_INSET_SHARE` of a framed sheet's content edges are left out (the neat line crossing the
streets, the margins' marks; an assembled canvas keeps all), and the content is the sheet inside its neat line with the line itself
trimmed off (`frame.content_box`). Suggested pairs of a placement that did not hold are offered only when they spread over
`MIN_SUGGEST_SPAN_PCT` of the map and the pairs held out of a fit agree with it within the gross limit (`vetted`); else none are
offered (lesson of 2026-12-06: pins on the frame and title).
"""

from dataclasses import dataclass, replace
from pathlib import Path
from typing import Final

import numpy

from hcm_pipeline.geo import MercatorBox, to_lnglat
from hcm_pipeline.jobs import JobContext, StepResult
from hcm_pipeline.placing import coarse, fine
from hcm_pipeline.placing.checks import gross_m, held_out, in_quadrature, span_pct
from hcm_pipeline.placing.city_guard import CITY_CENTRE_MARGIN, area_note, lands_in_city
from hcm_pipeline.placing.frame import content_box
from hcm_pipeline.placing.fullres import native_plan, warp_composite
from hcm_pipeline.placing.geometry import FloatArray, affine, apply, scale_of
from hcm_pipeline.placing.output import Placement, finish, suggestions, wait_for_help
from hcm_pipeline.placing.raster_io import Pair, Working, dpi_of, read_working
from hcm_pipeline.placing.reference import Reference, city_window, references, window_resolution
from hcm_pipeline.placing.replace_guard import OFF_PLACE
from hcm_pipeline.placing.series import SeriesJob
from hcm_pipeline.placing.stitched import retain_placed
from hcm_pipeline.placing.streets import grey_of, street_network

WORKING_PX: Final = 2400
LARGEST_WORKING_PX: Final = 6000
COARSE_WINDOW_PX: Final = 1000
MIDDLE_WINDOW_PX: Final = 1000
FINE_WINDOW_PX: Final = 2500
MIN_FINE_RESOLUTION: Final = 2.0
INCH_M: Final = 0.0254
# Without a stated scale the map may cover from this share of the city window's width up to all of it.
SMALLEST_SHARE: Final = 0.12
LARGEST_SHARE: Final = 1.0
SUGGEST_REACH_PX: Final = 40.0
# The fine pairing reaches this many pixels of the refined placement's reference.
REACH_PIXELS: Final = 4.0
# M9's rival share (`PROOF_MAX_RIVAL`): a rival agreeing with more than half the best's pairs refuses the placement.
RIVAL_MAX_SHARE: Final = 0.5
LOW_CONFIDENCE: Final = "No placement stood out against the reference: add about four points; the closest pairs are offered."
NO_SCALE: Final = "The map states no scale and no placement stood out: add about four points; the closest pairs are offered."
NO_WINDOW: Final = "The city has no bounds to look for this map in: set them in Settings, then retry."
OUTSIDE_CITY: Final = (
    "The best placement found lies outside the city, so no pairs are offered: add about four points of your own, or check the city's"
    " bounds in Settings."
)
# A placement more than this factor off the scale the map states is not the map's (a regional lock, a block pattern).
SCALE_SLACK: Final = 1.5
SCALE_NOTE: Final = (
    "This map would be placed at {ratio:.1f} times the size its stated scale gives, so it is not offered: open the version and place a"
    " few points in the georeferencer."
)
# Junctions this close to the content's edges (a share of its size) are the neat line's and the margins', not the streets'.
EDGE_INSET_SHARE: Final = 0.03
# Suggested pairs must spread over this share of the map, and at least `MIN_SUGGEST_CHECKS` held out of their fit must agree with it.
MIN_SUGGEST_SPAN_PCT: Final = 25.0
MIN_SUGGEST_CHECKS: Final = 3
UNVETTED: Final = (
    "The closest pairs found bunch in one part of the map or disagree with each other, so none are offered: add about four points of"
    " your own in the georeferencer."
)
# A placement that did not hold scores its pairs' closeness times this: at most medium, never "high" (AUTO_GCP_MIN_CONFIDENCE 0.6).
UNPROVEN_SHARE: Final = 0.55
NO_REFERENCE: Final = "No reference could be read for this city (OpenStreetMap did not answer): retry later, or add about four points."


@dataclass(frozen=True)
class Drawn:
    """A map's working copy: its skeleton points and junctions in working pixels, its extent, and full pixels per working pixel."""

    points: FloatArray
    junctions: FloatArray
    extent: tuple[float, float, float, float]
    scale: float
    path: Path
    name: str
    # Each junction's part (a sheet's name) when the map was assembled from parts; empty: every junction is the map's.
    parts: tuple[str, ...] = ()

    @property
    def size_px(self) -> float:
        left, top, right, bottom = self.extent
        return float(max(right - left, bottom - top))


def _crop(working: Working) -> tuple[int, int, int, int]:
    """The working copy's content as (left, top, right, bottom): inside its neat line with the line trimmed off, else inside its paper
    margins (`frame.content_box`); the whole copy when that leaves nothing."""
    left, top, right, bottom = content_box(grey_of(working.image))
    height, width = working.image.shape[:2]
    return (left, top, right, bottom) if right > left and bottom > top else (0, 0, width, height)


def inside_edges(points: FloatArray, extent: tuple[float, float, float, float]) -> FloatArray:
    """The `points` at least `EDGE_INSET_SHARE` of the extent's size inside each of its edges."""
    left, top, right, bottom = extent
    inset = EDGE_INSET_SHARE * max(right - left, bottom - top)
    across = (points[:, 0] >= left + inset) & (points[:, 0] <= right - inset)
    down = (points[:, 1] >= top + inset) & (points[:, 1] <= bottom - inset)
    return points[across & down]


def drawn_of(path: Path, name: str, size_px: int = WORKING_PX, framed: bool = True) -> Drawn:
    """The map's street skeleton and junctions inside its neat line, read with its long side at most `size_px` (never under
    `WORKING_PX`, never over `LARGEST_WORKING_PX`: an assembled atlas keeps its streets wide enough to find). An assembled canvas
    has no neat line of its own (`framed` false): all of it is the map."""
    working = read_working(path, min(LARGEST_WORKING_PX, max(WORKING_PX, size_px)))
    height, width = working.image.shape[:2]
    left, top, right, bottom = _crop(working) if framed else (0, 0, width, height)
    network = street_network(working.image[top:bottom, left:right])
    rows, cols = numpy.nonzero(network.skeleton)
    extent = (float(left), float(top), float(right), float(bottom))
    points = numpy.column_stack((cols + 0.5 + left, rows + 0.5 + top)).astype(numpy.float64)
    found = numpy.asarray(network.junctions(), numpy.float64).reshape(-1, 2) + numpy.array([left, top])
    if framed:
        points, found = inside_edges(points, extent), inside_edges(found, extent)
    return Drawn(points, found, extent, working.scale, path, name)


def known_metres_per_px(drawn: Drawn, scale: int | None, ground: float) -> float | None:
    """Mercator metres per working pixel from the map's stated scale and its scan's dpi, when both are known."""
    dpi = dpi_of(drawn.path)
    if scale is None or dpi is None:
        return None
    return scale * INCH_M / dpi * drawn.scale / ground


@dataclass(frozen=True)
class Search:
    """How a map is searched for: the quarter turns tried, its Mercator metres per working pixel when known some other way (a grid's
    mosaic), and whether its fit stays rigid (an affine: a mosaic of sheets on a surveyed grid has no drafting distortion to absorb)."""

    turns: tuple[float, ...] = coarse.QUARTER_TURNS
    metres_per_px: float | None = None
    rigid: bool = False


def _coarse(reference: Reference, drawn: Drawn, window: MercatorBox, known: float | None, search: Search) -> coarse.Coarse | None:
    low = SMALLEST_SHARE * window.width / drawn.size_px
    high = LARGEST_SHARE * window.width / drawn.size_px
    tried = coarse.hypotheses(coarse.scales(known, low, high), search.turns)
    return coarse.search(reference, drawn.points, tried, drawn.size_px)


def footprint(matrix: FloatArray, drawn: Drawn, margin: float = 0.2) -> MercatorBox:
    """Where the coarse placement puts the map, grown by `margin`."""
    left, top, right, bottom = drawn.extent
    corners = apply(matrix, numpy.array([[left, top], [right, top], [right, bottom], [left, bottom]]))
    low, high = corners.min(axis=0), corners.max(axis=0)
    return MercatorBox(float(low[0]), float(low[1]), float(high[0]), float(high[1])).expanded(margin)


@dataclass(frozen=True)
class Attempt:
    """What one map's placement found: the coarse placement, the fine fit, the reference it used and whether its rival was clean."""

    coarse: coarse.Coarse | None
    fit: fine.Fine | None
    reference: Reference | None
    rival_clean: bool = False

    def held(self) -> tuple[fine.Fine, Reference] | None:
        """The fit and its reference when the placement holds: a fit that holds and a rival that agrees with far fewer pairs."""
        return _holding(self.fit, self.reference, self.rival_clean)


def _holding(fit: fine.Fine | None, reference: Reference | None, rival_clean: bool) -> tuple[fine.Fine, Reference] | None:
    if fit is None or reference is None:
        return None
    return (fit, reference) if fit.holds and rival_clean else None


def fit_from(ctx: JobContext, series: SeriesJob, drawn: Drawn, start: FloatArray, search: Search) -> Attempt:
    """A placement refined in fine steps on a closer reference, then fitted on junctions within a few of its pixels."""
    box = footprint(start, drawn)
    ground = fine.ground_of(box.bounds().middle_lat)
    middle = references(ctx, series.reference_layers, box, window_resolution(box, MIDDLE_WINDOW_PX))
    if not middle:
        return Attempt(None, None, None)
    refined = coarse.refine(middle[0], drawn.points, coarse.Coarse(start, coarse.MIN_SCORE), drawn.size_px)
    finer = references(ctx, series.reference_layers, box, max(MIN_FINE_RESOLUTION, window_resolution(box, FINE_WINDOW_PX)))
    parts = drawn.parts or (drawn.name,)
    problem = fine.Problem(drawn.junctions, drawn.extent, finer[0].places, ground, gross_m(series.scale), parts, search.rigid)
    reach = max(fine.MIN_REACH_M / ground, REACH_PIXELS * middle[0].grid.resolution)
    return Attempt(refined, fine.fit(problem, refined.matrix, reach), finer[0])


def rival_is_clean(best: fine.Fine | None, rival: fine.Fine | None) -> bool:
    """M9's rival search on junctions: the rival placement agrees with at most `RIVAL_MAX_SHARE` of the best's pairs."""
    if best is None:
        return False
    return rival is None or len(rival.source) <= RIVAL_MAX_SHARE * len(best.source)


def _agreeing(attempt: Attempt) -> int:
    return 0 if attempt.fit is None else len(attempt.fit.source)


def _fine(ctx: JobContext, series: SeriesJob, drawn: Drawn, found: coarse.Coarse, search: Search) -> Attempt:
    """Each candidate placement fitted; the one agreeing with the most pairs wins, the runner-up is its rival."""
    tried = sorted(
        (fit_from(ctx, series, drawn, start, search) for start in (found.matrix, *found.others)), key=lambda each: -_agreeing(each)
    )
    best, rival = tried[0], tried[1].fit if len(tried) > 1 else None
    return replace(best, coarse=best.coarse or found, rival_clean=rival_is_clean(best.fit, rival))


DEFAULT_SEARCH: Final = Search()


def attempt(ctx: JobContext, series: SeriesJob, drawn: Drawn, window: MercatorBox, search: Search = DEFAULT_SEARCH) -> Attempt | None:
    """The coarse placement on the first reference rung that gives one, then the fine fit; None when no reference could be read."""
    rungs = references(ctx, series.reference_layers, window, window_resolution(window, COARSE_WINDOW_PX))
    if not rungs:
        return None
    best = Attempt(None, None, rungs[-1])
    known = _known(series, drawn, window, search)
    for rung in rungs:
        found = _coarse(coarse.loosened(rung), drawn, window, known, search)
        if found is None:
            continue
        if found.holds:
            return _fine(ctx, series, drawn, found, search)
        best = _better(best, found, rung)
    return best


def _better(previous: Attempt, found: coarse.Coarse, reference: Reference) -> Attempt:
    if previous.coarse is None or found.score > previous.coarse.score:
        return Attempt(found, None, reference)
    return previous


def _known(series: SeriesJob, drawn: Drawn, window: MercatorBox, search: Search) -> float | None:
    """The map's Mercator metres per working pixel when the search or the map's stated scale says it."""
    return search.metres_per_px or known_metres_per_px(drawn, series.scale, fine.ground_of(window.bounds().middle_lat))


def _pairs(source: FloatArray, target: FloatArray, scale: float) -> list[Pair]:
    return [Pair(float(x * scale), float(y * scale), float(mx), float(my)) for (x, y), (mx, my) in zip(source, target, strict=True)]


def _why(series: SeriesJob) -> tuple[str, str]:
    """The reason and note of a placement that did not hold: `no-scale` when the map states no scale."""
    return ("low-confidence", LOW_CONFIDENCE) if series.scale else ("no-scale", NO_SCALE)


def _help(ctx: JobContext, series: SeriesJob, drawn: Drawn, found: Attempt) -> StepResult:
    reason, note = _why(series)
    if found.coarse is None or found.reference is None:
        return wait_for_help(ctx, reason, note)
    reach = SUGGEST_REACH_PX * scale_of(found.coarse.matrix)
    source, target, closeness = fine.suggestion_pairs(drawn.junctions, found.reference.places, found.coarse.matrix, reach)
    if not vetted(source, target, drawn.extent, _gross_mercator(series, target)):
        ctx.log.warn(f"{drawn.name}: {len(source)} closest pairs bunch or disagree on held-out checks; none offered", ctx.step)
        return wait_for_help(ctx, reason, UNVETTED)
    scores = [round(score * UNPROVEN_SHARE, 3) for score in closeness]
    return wait_for_help(ctx, reason, note, suggestions(ctx, _pairs(source, target, drawn.scale), scores, len(drawn.junctions)))


def _gross_mercator(series: SeriesJob, target: FloatArray) -> float:
    """The gross limit of the series' checks in Mercator metres where the pairs lie."""
    ground = fine.ground_of(to_lnglat(*target.mean(axis=0))[1]) if len(target) else 1.0
    return gross_m(series.scale) / ground


def vetted(source: FloatArray, target: FloatArray, extent: tuple[float, float, float, float], gross: float) -> bool:
    """Suggested pairs worth offering: they spread over `MIN_SUGGEST_SPAN_PCT` of the map, and an affine fitted on those outside the
    held-out blocks puts at least `MIN_SUGGEST_CHECKS` held-out ones within `gross` (Mercator metres) of their places, at the median."""
    if span_pct(source, extent) < MIN_SUGGEST_SPAN_PCT:
        return False
    held = held_out(source, extent)
    matrix = affine(source[~held], target[~held])
    if matrix is None or int(held.sum()) < MIN_SUGGEST_CHECKS:
        return False
    errors = numpy.hypot(*(apply(matrix, source[held]) - target[held]).T)
    return float(numpy.median(errors)) <= gross


def misplaced(ctx: JobContext, series: SeriesJob, drawn: Drawn, found: Attempt) -> str | None:
    """The city guard: why the attempt's placement is not the map's (outside the city's bounds or area, or off its stated scale), in
    one line; None when it may be (or there is nothing to judge)."""
    city = city_window(ctx, 0.0)
    if city is None or found.coarse is None:
        return None
    box = footprint(found.coarse.matrix, drawn, 0.0)
    if not lands_in_city(box, city):
        return OUTSIDE_CITY
    return area_note(ctx, box) or off_scale(series, drawn, found.coarse.matrix, city)


def off_scale(series: SeriesJob, drawn: Drawn, matrix: FloatArray, city: MercatorBox) -> str | None:
    """Why a placement's scale is not the map's stated one (more than `SCALE_SLACK` off), or None (also when no scale is known)."""
    known = known_metres_per_px(drawn, series.scale, fine.ground_of(city.bounds().middle_lat))
    if known is None:
        return None
    ratio = coarse.hypothesis_of(matrix).metres_per_px / known
    return SCALE_NOTE.format(ratio=ratio) if not 1 / SCALE_SLACK <= ratio <= SCALE_SLACK else None


def place_map(ctx: JobContext, series: SeriesJob, drawn: Drawn, method: str = "match", placed: int = 1) -> StepResult:
    """One map placed by its streets, or parked for a person with the closest pairs."""
    window = city_window(ctx, CITY_CENTRE_MARGIN)
    if window is None:
        return wait_for_help(ctx, "low-confidence", NO_WINDOW)
    found = attempt(ctx, series, drawn, window)
    if found is None:
        return wait_for_help(ctx, "low-confidence", NO_REFERENCE)
    wrong = misplaced(ctx, series, drawn, found)
    if wrong is not None:
        ctx.log.warn(f"{drawn.name}: the best placement is not the map's ({wrong}); no pairs offered", ctx.step)
        return wait_for_help(ctx, OFF_PLACE, wrong)
    held = found.held()
    if held is None:
        return _help(ctx, series, drawn, found)
    return _warped(ctx, series, drawn, held, (method, placed))


def _warped(ctx: JobContext, series: SeriesJob, drawn: Drawn, held: tuple[fine.Fine, Reference], how: tuple[str, int]) -> StepResult:
    """The original warped through the fit's pairs, and the report with the reference's own error in quadrature."""
    fit, reference = held
    method, placed = how
    checked = replace(fit.checked, rmse_m=in_quadrature(fit.checked.rmse_m, reference.error_m))
    plan = native_plan(drawn.path, _pairs(fit.source, fit.target, drawn.scale), fit.transform.kind == "tps", series.nearest)
    warped = warp_composite(drawn.path, ctx.local("warped.tif"), plan, lambda line: ctx.log.info(line, ctx.step))
    retain_placed(ctx, drawn.path, series.colour)
    placement = Placement(method, series.encoding, checked, True, series.scale, series.paper_transparent)
    return finish(ctx, placement, warped, placed)
