"""An atlas's pages or overlapping pieces laid out on their own (docs/research/M20-import-local.md §19): names, seams, one bundle.

1. The sheets as bounded working copies (`sheetwork`): cropped to their content, blank pages told apart, all on one cell.
2. The grid from their names (`sheetnames`); for names in order alone, the few likeliest column counts are each tried and the one whose
   seams join best is kept.
3. Each sheet's turn and flip: every variant its shape allows is tried once against its neighbours (a strong fit that wins `ORIENT_GAIN`).
4. The seams of every pair of grid neighbours (`seams`), then every sheet's place at once (`bundle`), and the verdict (`quality`).
5. When that layout is not `good`, the sheets laid out again by their common features (`featured`, §19.14: any turn, no names
   needed, overlapping pieces only); the better verdict of the two is kept.

A `Proposal` is what the placers mosaic when it is `good` (`tiles`, through `canvas_window`), and what the owner checks otherwise
(`layout_files`). An owner's layout (`owner_layout`) fixes the grid, the variants and the sheets left out before steps 3 and 4.
"""

import functools
import math
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Final

import numpy

from hcm_pipeline.placing import bundle, featured, jigsaw, quadrants, sheetnames
from hcm_pipeline.placing.canvas_window import Tile
from hcm_pipeline.placing.quality import Measures, Quality, judged
from hcm_pipeline.placing.seams import ABUT_RMS_PX, STRONG_SCORE, Seam, seam_of
from hcm_pipeline.placing.sheetwork import Part, allowed, at_true_size, cell_of, on_cell, read_parts, true_size
from hcm_pipeline.placing.streets import UInt8Array

ORIENT_GAIN: Final = 0.2
ORIENT_PASSES: Final = 2
CANVAS_MAX_PX: Final = 20_000
# The features and the edge jigsaw compare every pair of sheets: a longer series (the 4,534 sheets of the 1:500) keeps its names' grid.
PAIRWISE_MAX: Final = 400
# A city grid's quarters 1-4 as printed: along the rows from the top left (checked on the 1:500's 14C1-4: Hotel Capitol east of the
# old City Hall, the CEC south of it, the Dâmbovița in the south-east quarter).
PRINTED_ORDER: Final = 0
SIDES: Final = (("right", 0, 1), ("below", 1, 0))
NO_FRAME: Final = "no-frame"
# A sheet whose name gives no cell where most names do (`Seria 11/pta lahovari`): a person places it (2026-12-08).
NO_NAME: Final = "no-name"
Cell = tuple[int, int]


@dataclass
class Plan:
    """What the seams are measured on: the parts, their cells, each one's variant, the sheets kept out (with why) and the cell."""

    parts: list[Part]
    cells: dict[int, Cell]
    variants: dict[int, int]
    cell: tuple[int, int]
    out: dict[int, str] = field(default_factory=dict)
    fixed: dict[tuple[int, int], tuple[float, float]] = field(default_factory=dict)
    angles: dict[int, float] = field(default_factory=dict)
    # Sheets stretched to the cell (`sheetwork.on_cell`): the features' and the edges' layouts are measured so; the names' and the
    # seams' on each sheet's true size (`sheetwork.true_size`).
    stretched: bool = False
    _images: dict[tuple[int, int], UInt8Array] = field(default_factory=dict)

    def image(self, index: int, variant: int | None = None) -> UInt8Array:
        """The sheet on the cell's scale in `variant` (its own by default), whole and never stretched (`sheetwork.true_size`); only its
        own variant is kept (a trial one is made each time)."""
        chosen = self.variants[index] if variant is None else variant
        if chosen != self.variants[index]:
            return self._drawn(index, chosen)
        key = (index, chosen)
        if key not in self._images:
            self._images[key] = self._drawn(index, chosen)
        return self._images[key]

    def _drawn(self, index: int, variant: int) -> UInt8Array:
        return (on_cell if self.stretched else at_true_size)(self.parts[index], variant, self.cell)

    def size(self, index: int) -> tuple[int, int]:
        """The sheet's size on the cell's scale as its seams were measured (width, height)."""
        return self.cell if self.stretched else true_size(self.parts[index], self.variants[index], self.cell)

    def turn(self, index: int, variant: int) -> None:
        self._images.pop((index, self.variants[index]), None)
        self.variants[index] = variant

    def pairs(self) -> list[tuple[int, int, str]]:
        """Every pair of neighbouring cells, both kept: (first, second, the side the second is on)."""
        at = {cell: index for index, cell in self.cells.items() if index not in self.out}
        found: list[tuple[int, int, str]] = []
        for (row, col), index in at.items():
            found.extend(_neighbours(at, index, row, col))
        return found


def _neighbours(at: Mapping[Cell, int], index: int, row: int, col: int) -> list[tuple[int, int, str]]:
    """The sheet's neighbours to its right and below, where there is one."""
    beside = ((side, (row + dr, col + dc)) for side, dr, dc in SIDES)
    return [(index, at[cell], side) for side, cell in beside if cell in at]


def measured(plan: Plan, pair: tuple[int, int, str], variants: Mapping[int, int] | None = None) -> Seam:
    first, second, side = pair
    if (first, second) in plan.fixed:
        dx, dy = plan.fixed[(first, second)]
        return Seam(first, second, side, dx, dy, 1.0, 0.0, "owner")
    chosen = variants or {}
    return seam_of(plan.image(first, chosen.get(first)), plan.image(second, chosen.get(second)), first, second, side)


def seams_of(plan: Plan) -> list[Seam]:
    return [measured(plan, pair) for pair in plan.pairs()]


def _support(seams: Sequence[Seam]) -> float:
    return float(numpy.mean([max(0.0, seam.score) for seam in seams])) if seams else 0.0


def _sheet_score(plan: Plan, index: int, variant: int) -> float:
    pairs = [pair for pair in plan.pairs() if index in pair[:2]]
    return _support([measured(plan, pair, {index: variant}) for pair in pairs])


def _turn_of(plan: Plan, index: int) -> tuple[float, int] | None:
    """The sheet's better variant and how much it gains, when it is not strong as it is and another variant fits strongly by
    `ORIENT_GAIN` more; else None."""
    current = _sheet_score(plan, index, plan.variants[index])
    if current >= STRONG_SCORE:
        return None
    best_score, best = max((_sheet_score(plan, index, variant), variant) for variant in allowed(plan.parts[index], plan.cell))
    return (best_score - current, best) if best_score >= STRONG_SCORE and best_score > current + ORIENT_GAIN else None


def _turn_pass(plan: Plan, free: set[int]) -> bool:
    """One pass: the sheets that gain most are turned first, each checked again just before (a neighbour turned before it may have
    made it fit); True when one was turned."""
    found = ((_turn_of(plan, index), index) for index in sorted(free - set(plan.out)))
    ranked = sorted(((turn, index) for turn, index in found if turn is not None), reverse=True)
    return sum(_turned_again(plan, index) for _first, index in ranked) > 0


def _turned_again(plan: Plan, index: int) -> bool:
    """The sheet turned when it still gains (its neighbours as they are now); True when it was."""
    again = _turn_of(plan, index)
    if again is not None:
        plan.turn(index, again[1])
    return again is not None


def orient(plan: Plan, free: set[int]) -> None:
    """Each free sheet turned to the variant its neighbours agree with (strongly, and by `ORIENT_GAIN`), surest first, in at most
    `ORIENT_PASSES` passes."""
    for _ in range(ORIENT_PASSES):
        if not _turn_pass(plan, free):
            return


@dataclass(frozen=True)
class Proposal:
    """A layout: its plan, the grid it came from, its seams, the bundle's answer and the verdict."""

    plan: Plan
    grid: sheetnames.NameGrid
    seams: tuple[Seam, ...]
    solved: bundle.Solved
    quality: Quality

    @property
    def left_out(self) -> dict[int, str]:
        unseamed = {index: "no-seam" for index in self.solved.left_out}
        return {**self.plan.out, **unseamed}

    def tiles(self, longest: int = CANVAS_MAX_PX) -> tuple[list[tuple[int, Tile]], tuple[int, int]]:
        """Each placed sheet as a tile on a canvas whose long side is at most `longest`, and the canvas's size."""
        return tiles_of(self.plan, self.solved.positions, longest)


def tiles_of(plan: Plan, positions: Mapping[int, tuple[float, float]], longest: int) -> tuple[list[tuple[int, Tile]], tuple[int, int]]:
    if not positions:
        return [], (1, 1)
    places = numpy.array(list(positions.values()))
    low = places.min(axis=0)
    span = places.max(axis=0) - low + numpy.array(plan.cell)
    factor = min(_native(plan), longest / float(span.max()))
    found = []
    for index, (x, y) in positions.items():
        part = plan.parts[index]
        size = plan.size(index)
        width, height = max(1, round(size[0] * factor)), max(1, round(size[1] * factor))
        left, top = round((x - low[0]) * factor), round((y - low[1]) * factor)
        tile = Tile(part.path, part.box, plan.variants[index], left, top, width, height, plan.angles.get(index, 0.0), part.frame)
        found.append((index, tile))
    width, height = (max(1, min(longest, math.ceil(side * factor))) for side in span)
    return found, (width, height)


def _native(plan: Plan) -> float:
    """Canvas pixels per cell pixel at the scans' own resolution (the median part's)."""
    return float(numpy.median([part.scale * part.image.shape[1] / plan.cell[0] for part in plan.parts]) or 1.0)


def _initial(parts: Sequence[Part], cell: tuple[int, int]) -> dict[int, int]:
    return {part.index: allowed(part, cell)[0] for part in parts}


def _best_order(plan: Plan, names: Sequence[str]) -> sheetnames.NameGrid:
    """Of the likeliest column counts for names in order, the one whose seams join best."""
    tried = []
    for cols in sheetnames.col_candidates(sheetnames.order_count(names), plan.cell[0] / plan.cell[1]):
        grid = sheetnames.ordered(names, cols)
        plan.cells = grid.cells
        tried.append((_support(seams_of(plan)), -cols, grid))
    best = max(tried, key=lambda item: (item[0], item[1]))[2]
    plan.cells = best.cells
    return best


def _best_blocks(plan: Plan, grid: sheetnames.NameGrid) -> sheetnames.NameGrid:
    """Quadrant folders' blocks each on the row order and column direction whose own seams join best (`quadrants.best_cells`); every
    seam is measured once however many options share it."""
    cache: dict[tuple[int, int, str], Seam] = {}

    def support(cells: Mapping[int, Cell], members: frozenset[int]) -> float:
        at = {cell: index for index, cell in cells.items() if index not in plan.out}
        pairs = [pair for (row, col), index in at.items() for pair in _neighbours(at, index, row, col) if members & set(pair[:2])]
        return _support([_cached(cache, plan, pair) for pair in pairs])

    cells = quadrants.best_cells(grid.blocks, support)
    plan.cells = cells
    return replace(grid, cells=cells)


def _cached(cache: dict[tuple[int, int, str], Seam], plan: Plan, pair: tuple[int, int, str]) -> Seam:
    if pair not in cache:
        cache[pair] = measured(plan, pair)
    return cache[pair]


def _counted(plan: Plan) -> int:
    """The sheets that are part of the map: all but the blank pages and those the owner marked out."""
    return len(plan.parts) - sum(reason in {"blank", "not-part"} for reason in plan.out.values())


def _held(answer: bundle.Solved) -> int:
    """The placed sheets the verdict counts: those a kept seam touches (a sheet held by its cell's prior alone proves nothing of the
    layout); a lone sheet counts as placed."""
    touched = {seam.a for seam in answer.kept} | {seam.b for seam in answer.kept}
    placed = set(answer.positions)
    return len(placed) if len(placed) <= 1 else len(placed & touched)


def _measures(plan: Plan, seams: Sequence[Seam], answer: bundle.Solved, by_frames: bool = False) -> Measures:
    """What the verdict reads. Every seam the bundle did not keep (missing, or dropped as disagreeing) scores 0, so a grid whose
    neighbours mostly say nothing is never `good` however well its few strong seams agree (M20 §19.5). With `by_frames` (sheets cut
    at their neat lines on a named grid, `bundle.confirmed`) the neat lines place every sheet: each counts as placed, and a seam that
    says nothing is no evidence either way (only one that contradicts the grid scores 0). The 1911-1914 cadastral plan's 113 framed
    sheets were judged `poor` with 19 % "joined" because a blank edge's missing seam counted against sheets the frames had placed
    exactly (2026-12-08)."""
    residuals = [max(residual, seam.rms) for seam, residual in zip(answer.kept, answer.residuals, strict=True)]
    unkept = len(answer.dropped) if by_frames else len(seams) - len(answer.kept)
    scores = [seam.score for seam in answer.kept] + [0.0] * unkept
    moved = max(answer.moved.values(), default=0.0)
    placed = len(answer.positions) if by_frames else _held(answer)
    return Measures(placed, _counted(plan), scores, residuals, moved)


def _marked(seams: Sequence[Seam], dropped: Sequence[Seam]) -> tuple[Seam, ...]:
    """The seams with those the bundle dropped marked `weak` (they disagree with the others)."""
    pairs = {(seam.a, seam.b) for seam in dropped}
    return tuple(replace(seam, state="weak") if (seam.a, seam.b) in pairs else seam for seam in seams)


def solved(plan: Plan, grid: sheetnames.NameGrid, named_places: bool = False) -> Proposal:
    """The seams measured and the bundle solved on a plan whose cells and variants are set; with its verdict. With `named_places` (a
    city grid) the names place every sheet and the seams only confirm them (`bundle.confirmed`); so do the cells of sheets cut at
    their neat lines that abut (`neat_lined`, `abutting`)."""
    seams = seams_of(plan)
    cells = {index: cell for index, cell in plan.cells.items() if index not in plan.out}
    from_order = set(cells) if grid.source == "order" else set()
    on_cells = _on_cells(plan, seams, named_places)
    answer = bundle.confirmed(cells, seams, plan.cell) if on_cells else bundle.solve(cells, seams, plan.cell, from_order)
    by_frames = _by_frames(plan, on_cells)
    return Proposal(plan, grid, _marked(seams, answer.dropped), answer, judged(_measures(plan, seams, answer, by_frames)))


def initial_out(parts: Sequence[Part], grid: sheetnames.NameGrid) -> dict[int, str]:
    """The sheets kept out from the start: the blank pages, the foreign sheets the names did not read, and the sheets of a framed
    series whose own frame was not found (`no-frame`: named in Help calibrate, never mosaicked with their margins)."""
    blank = {part.index: "blank" for part in parts if part.blank}
    unread = {index: NO_NAME if index in grid.nameless else "no-join" for index in grid.unread}
    return blank | unread | unframed_out(parts)


def _by_frames(plan: Plan, on_cells: bool) -> bool:
    """The neat lines place the sheets (`_measures`): sheets cut at their neat lines, on their cells."""
    return on_cells and neat_lined(plan.parts)


def _on_cells(plan: Plan, seams: Sequence[Seam], named_places: bool) -> bool:
    """The cells place the sheets (`bundle.confirmed`): a city grid's names, or sheets cut at their neat lines that abut."""
    return named_places or (neat_lined(plan.parts) and abutting(seams, plan.cell))


def neat_lined(parts: Sequence[Part]) -> bool:
    """True when the sheets are cut at their neat lines (`framing`)."""
    return any(part.frame for part in parts)


def abutting(seams: Sequence[Seam], cell: tuple[int, int]) -> bool:
    """True when the strong seams (if any) step a whole cell across: sheets cut at their neat lines that abut, which their cells place
    exactly (a weak seam's guess opened gaps and overlaps of 3 % of a cell at the plan cadastral's neat lines, lesson of 2026-11-24);
    pages framed around an overlap step less and are placed by their seams. A shift along the seam is no overlap."""
    across = [abs(seam.dx - cell[0]) if seam.side == "right" else abs(seam.dy - cell[1]) for seam in seams if seam.score >= STRONG_SCORE]
    return not across or float(numpy.median(across)) <= bundle.OUTLIER_PX


def unframed_out(parts: Sequence[Part]) -> dict[int, str]:
    """The sheets of a framed series whose own frame was not found, kept out as `no-frame` (`sheetwork.framed_part`)."""
    return {part.index: NO_FRAME for part in parts if part.unframed}


def propose(named: Sequence[tuple[str, Path]]) -> Proposal:
    """The series laid out from its names and seams (`named`: each part's name, relative to the archive, and its scan)."""
    parts = read_parts(named)
    cell = cell_of(parts)
    names = [name for name, _path in named]
    grid = sheetnames.grid_of(names, cell[0] / cell[1])
    plan = Plan(parts, dict(grid.cells), _initial(parts, cell), cell, initial_out(parts, grid))
    grid = _chosen(plan, names, grid)
    city = sheetnames.city(names, PRINTED_ORDER) is not None
    if not city:
        orient(plan, set(plan.cells))
    by_names = solved(plan, grid, city)
    if by_names.quality.verdict == "good" or len(parts) > PAIRWISE_MAX:
        return by_names
    return best_of([by_names, from_features(parts, cell, by_names.plan.out), from_edges(parts, cell, by_names.plan.out, names)])


def _chosen(plan: Plan, names: Sequence[str], grid: sheetnames.NameGrid) -> sheetnames.NameGrid:
    """The names' grid with what the seams decide (the column count of names in order); a city grid's quarters as printed."""
    if grid.source == "order":
        return _best_order(plan, names)
    if grid.blocks:
        return _best_blocks(plan, grid)
    printed = sheetnames.city(names, PRINTED_ORDER)
    if printed is None:
        return grid
    plan.cells = printed.cells
    return printed


def best_of(found: Sequence[Proposal | None]) -> Proposal:
    """The best of the layouts tried (the first, the names', is always there)."""
    return functools.reduce(better, [proposal for proposal in found if proposal is not None])


RANK: Final = {"poor": 0, "check": 1, "good": 2}


def _rank(proposal: Proposal) -> tuple[int, float, float]:
    quality = proposal.quality
    return RANK[quality.verdict], quality.placed_pct, quality.seam_median


def better(first: Proposal, second: Proposal) -> Proposal:
    """The layout with the better verdict, then more sheets placed, then the better seams; the first on a tie."""
    return second if _rank(second) > _rank(first) else first


def from_features(parts: Sequence[Part], cell: tuple[int, int], out: Mapping[int, str]) -> Proposal | None:
    """The series laid out by its sheets' common features (`featured`, M20 §19.14), judged like the names' layout; None when no
    two sheets link."""
    found = featured.layout(parts, cell, out)
    if found is None:
        return None
    variants = {part.index: found.variants.get(part.index, allowed(part, cell)[0]) for part in parts}
    plan = Plan(list(parts), _cells_of(found.positions, cell), variants, cell, dict(out), angles=found.angles, stretched=True)
    left = tuple(index for index in found.left_out if index not in out)
    answer = bundle.Solved(found.positions, found.kept, found.residuals, found.dropped, left, dict.fromkeys(found.positions, 0.0))
    grid = sheetnames.NameGrid(dict(plan.cells), _extent(plan.cells, 0), _extent(plan.cells, 1), "seam")
    seams = found.kept + found.dropped
    return Proposal(plan, grid, _marked(seams, found.dropped), answer, judged(_measures(plan, seams, answer)))


def _cells_of(positions: Mapping[int, tuple[float, float]], cell: tuple[int, int]) -> dict[int, Cell]:
    """Each placed sheet's nearest grid cell (row, column) from its place, counted from the least."""
    if not positions:
        return {}
    low_x = min(x for x, _y in positions.values())
    low_y = min(y for _x, y in positions.values())
    return {index: (round((y - low_y) / cell[1]), round((x - low_x) / cell[0])) for index, (x, y) in positions.items()}


def _extent(cells: Mapping[int, Cell], axis: int) -> int:
    return 1 + max((cell[axis] for cell in cells.values()), default=0)


def _numbers(names: Sequence[str]) -> dict[int, int]:
    numbers = ((index, sheetnames.number_of(Path(name).stem)) for index, name in enumerate(names))
    return {index: number for index, number in numbers if number is not None}


def _edge_seam(tables: Sequence[jigsaw.Table], order: jigsaw.Order, pair: tuple[int, int, str], cell: tuple[int, int]) -> Seam:
    """The abutting seam the edges' continuity says: strong when it counts against the series' own baseline, else missing (0)."""
    a, b, side = pair
    found = jigsaw.counted(tables, order, a, b, side)
    score, shift = found if found is not None else (0.0, 0)
    dx, dy = (float(cell[0]), float(shift)) if side == "right" else (float(shift), float(cell[1]))
    return Seam(a, b, side, dx, dy, score, ABUT_RMS_PX, "strong" if found is not None else "missing")


@dataclass(frozen=True)
class _Edges:
    """A series' parts on the cell with their edges' continuity tables."""

    parts: Sequence[Part]
    cell: tuple[int, int]
    out: Mapping[int, str]
    variants: dict[int, int]
    tables: list[jigsaw.Table]


def _edges(parts: Sequence[Part], cell: tuple[int, int], out: Mapping[int, str]) -> _Edges:
    variants = {part.index: allowed(part, cell)[0] for part in parts}
    found = {part.index: jigsaw.edges_of(on_cell(part, variants[part.index], cell)) for part in parts if part.index not in out}
    return _Edges(parts, cell, out, variants, [jigsaw.table(found, "right", cell[1]), jigsaw.table(found, "below", cell[0])])


def _edge_proposal(edges: _Edges, cells: dict[int, Cell], order: jigsaw.Order) -> Proposal:
    """The layout on `cells`, every neighbour pair's seam read from the edges, judged like any other."""
    plan = Plan(list(edges.parts), cells, dict(edges.variants), edges.cell, dict(edges.out), stretched=True)
    seams = [_edge_seam(edges.tables, order, pair, edges.cell) for pair in plan.pairs()]
    answer = bundle.solve(cells, seams, edges.cell, set(cells))
    grid = sheetnames.NameGrid(dict(cells), _extent(cells, 0), _extent(cells, 1), "seam")
    return Proposal(plan, grid, _marked(seams, answer.dropped), answer, judged(_measures(plan, seams, answer)))


def from_edges(parts: Sequence[Part], cell: tuple[int, int], out: Mapping[int, str], names: Sequence[str]) -> Proposal | None:
    """The series laid out as pages that only touch (`jigsaw`, M20 §19.15): on the grid its numbers give once the edges below agree
    on the numbers' stride, else by the edges alone; None when no two pages join."""
    edges = _edges(parts, cell, out)
    numbers = {index: number for index, number in _numbers(names).items() if index not in out}
    found = jigsaw.joins(edges.tables, jigsaw.Order(numbers))
    order = jigsaw.Order(numbers, jigsaw.stride_of(found, numbers))
    if order.stride is not None:
        return _edge_proposal(edges, jigsaw.numbered_cells(order, found), order)
    cells, _used = jigsaw.assemble(found, jigsaw.fitting(edges.tables))
    return _edge_proposal(edges, cells, order) if len(cells) > 1 else None
