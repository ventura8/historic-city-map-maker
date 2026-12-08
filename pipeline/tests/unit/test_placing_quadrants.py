"""A map scanned as four quadrant folders, abutting seams past a dark edge band, sheets at their true size and the framed verdict
(docs/research/M20-import-local.md §19.1, §19.3, §19.5), against names and synthetic series."""

from collections.abc import Mapping
from pathlib import Path

import numpy
import pytest
from hcm_pipeline.archive import grammar
from hcm_pipeline.placing import autostitch, bundle, quadrants, seams, sheetnames, sheetwork
from hcm_pipeline.placing.seams import Seam

from tests.synthetic.sheets import SheetsSpec, make_series, seam_errors


@pytest.mark.parametrize(
    ("folder", "quadrant"),
    [("1_quadrat", 1), ("Quadrant IV", 4), ("cadran-3", 3), ("II quadrant", 2), ("quadrante_2", 2), ("4 Quadrat", 4)],
)
def test_happy_path_a_quadrant_folder_gives_its_quadrant(folder: str, quadrant: int) -> None:
    """Scenarios: S-P20-HAPPY-STITCH-QUADRANTS"""
    assert grammar.quadrant_of(folder) == quadrant


@pytest.mark.parametrize("folder", ["quadrat", "5_quadrat", "1_quadrat_2", "Seria 11", "row1", "V quadrant"])
def test_bad_path_a_folder_without_one_quadrant_number_is_no_quadrant(folder: str) -> None:
    """Scenarios: S-P20-BAD-STITCH-QUADRANTS"""
    assert grammar.quadrant_of(folder) is None


def _names(counts: dict[str, int]) -> list[str]:
    return [f"{folder}/img{index:03d}.jpg" for folder, count in counts.items() for index in range(1, count + 1)]


def test_happy_path_quadrant_folders_are_a_two_by_two_super_grid_counted_outward() -> None:
    """Scenarios: S-P20-HAPPY-STITCH-QUADRANTS"""
    names = _names({"1_quadrat": 6, "2_quadrat": 6, "3_quadrat": 6, "4_quadrat": 6})

    grid = sheetnames.grid_of(names, 480 / 360)

    assert (grid.rows, grid.cols, grid.source, len(grid.blocks)) == (6, 4, "name", 4)
    # I north-east: its first row is the one next to the middle parallel, its first column the one next to the middle meridian.
    assert [grid.cells[index] for index in range(6)] == [(2, 2), (2, 3), (1, 2), (1, 3), (0, 2), (0, 3)]
    # II north-west: read right to left.
    assert [grid.cells[index] for index in range(6, 8)] == [(2, 1), (2, 0)]
    # III south-west and IV south-east: top down from the middle.
    assert [grid.cells[index] for index in (12, 13, 18, 19)] == [(3, 1), (3, 0), (3, 2), (3, 3)]


@pytest.mark.parametrize(
    "folders",
    [
        {"1_quadrat": 4, "misc": 4},
        {"1_quadrat": 4, "Quadrant I": 4},
        {"1_quadrat": 8},
    ],
    ids=["a-foreign-folder", "a-quadrant-twice", "one-folder"],
)
def test_bad_path_folders_that_are_not_distinct_quadrants_are_no_super_grid(folders: dict[str, int]) -> None:
    """Scenarios: S-P20-BAD-STITCH-QUADRANTS"""
    grid = sheetnames.grid_of(_names(folders), 1.0)

    assert grid.blocks == ()


def test_happy_path_each_block_takes_the_option_its_seams_prefer_and_the_default_on_a_tie() -> None:
    """Scenarios: S-P20-HAPPY-STITCH-QUADRANTS"""
    blocks = quadrants.blocks_of({1: [0, 1, 2, 3], 2: [4, 5, 6, 7]}, 2)
    wanted = blocks[0].cells((0, 1), False)

    def support(cells: Mapping[int, tuple[int, int]], members: frozenset[int]) -> float:
        return 1.0 if members == frozenset(blocks[0].members) and all(cells[index] == wanted[index] for index in members) else 0.0

    found = quadrants.best_cells(blocks, support)

    assert {index: found[index] for index in range(4)} == wanted
    assert {index: found[index] for index in range(4, 8)} == blocks[1].options()[0]


def test_happy_path_a_tall_block_tries_its_default_and_its_reverse_only() -> None:
    block = quadrants.Block(tuple(range(10)), (0, 0), 5, 2, False, False)

    assert len(block.options()) == 4


def test_happy_path_a_quadrant_series_is_laid_out_whole_and_true(tmp_path: Path) -> None:
    """Scenarios: S-P20-HAPPY-STITCH-QUADRANTS"""
    series = make_series(tmp_path, SheetsSpec(rows=6, cols=4, overlap=0.06, names="quadrat"))

    proposal = autostitch.propose(series.named)

    names = [name for name, _path in series.named]
    assert all(proposal.plan.cells[index] == (series.truth[name].row, series.truth[name].col) for index, name in enumerate(names))
    errors = seam_errors(series, [(names[index], place) for index, place in proposal.solved.positions.items()])
    assert float(numpy.median(errors)) <= 1.5
    assert proposal.quality.verdict == "good"


def test_bad_path_a_block_scanned_in_another_row_order_is_put_back_by_its_seams(tmp_path: Path) -> None:
    """Scenarios: S-P20-BAD-STITCH-QUADRANTS"""
    series = make_series(tmp_path, SheetsSpec(rows=6, cols=4, overlap=0.06, names="quadrat", shuffle=False))
    swapped = {"4_quadrat/img401.tif": "4_quadrat/img405.tif", "4_quadrat/img402.tif": "4_quadrat/img406.tif"}
    swapped |= {value: key for key, value in swapped.items()}
    named = [(swapped.get(name, name), path) for name, path in series.named]

    proposal = autostitch.propose(named)

    truth = {swapped.get(name, name): series.truth[name] for name, _path in series.named}
    names = [name for name, _path in named]
    assert all(proposal.plan.cells[index] == (truth[name].row, truth[name].col) for index, name in enumerate(names))


def _part(width: int, height: int) -> sheetwork.Part:
    return sheetwork.Part(0, "a.tif", Path("a.tif"), numpy.full((height, width), 200, numpy.uint8), 1.0, (0, 0, width, height), False)


@pytest.mark.parametrize(
    ("size", "variant", "expected"),
    [((90, 200), 0, (90, 200)), ((50, 110), 0, (91, 200)), ((200, 90), 1, (90, 200)), ((100, 180), 0, (100, 180))],
    ids=["narrower", "scanned-smaller", "turned", "shorter"],
)
def test_happy_path_a_sheet_keeps_its_true_shape_on_the_cell(size: tuple[int, int], variant: int, expected: tuple[int, int]) -> None:
    assert sheetwork.true_size(_part(*size), variant, (100, 200)) == expected
    assert sheetwork.at_true_size(_part(*size), variant, (100, 200)).shape == expected[::-1]


def test_happy_path_abutting_edges_are_read_inside_a_dark_scan_band() -> None:
    rng = numpy.random.default_rng(3)
    lines = numpy.where(rng.random(400) < 0.15, 40, 235).astype(numpy.uint8)
    a = numpy.repeat(lines[:, None], 200, axis=1)
    b = numpy.repeat(numpy.roll(lines, -7)[:, None], 200, axis=1)
    a[:, -5:] = 10
    b[:, :2] = 15

    found = seams.abutting(a, b, 0, 1)

    assert (found.dy, found.state) == (7.0, "strong")
    assert seams.inset(a[:, ::-1][:, :20], 6) == 5


def test_bad_path_a_narrower_sheet_s_common_area_stays_within_it() -> None:
    a = numpy.zeros((50, 100), numpy.uint8)
    b = numpy.zeros((50, 30), numpy.uint8)

    first, second = seams.common(a, b, 80, 0) or (a, b)

    assert first.shape == second.shape == (50, 20)
    assert seams.common(a, b, 95, 0) is None


def _framed_plan(count: int) -> autostitch.Plan:
    parts = [
        sheetwork.Part(
            index,
            f"{index}.tif",
            Path(f"{index}.tif"),
            numpy.zeros((20, 20), numpy.uint8),
            1.0,
            (0, 0, 20, 20),
            False,
            frame=((0, 0), (20, 0), (20, 20), (0, 20)),
        )
        for index in range(count)
    ]
    return autostitch.Plan(parts, {index: (0, index) for index in range(count)}, dict.fromkeys(range(count), 0), (20, 20))


def test_happy_path_framed_sheets_on_their_cells_count_as_placed_and_a_silent_seam_is_no_evidence() -> None:
    """Scenarios: S-P20-HAPPY-STITCH-FRAMED"""
    plan = _framed_plan(4)
    found = [
        Seam(0, 1, "right", 20.0, 0.0, 0.9, 0.5, "strong"),
        Seam(1, 2, "right", 20.0, 0.0, 0.0, 0.0, "missing"),
        Seam(2, 3, "right", 20.0, 0.0, 0.8, 0.5, "strong"),
    ]
    answer = bundle.confirmed(plan.cells, found, plan.cell)

    framed = autostitch._measures(plan, found, answer, by_frames=True)
    seamed = autostitch._measures(plan, found, answer)

    assert (framed.placed, list(framed.scores)) == (4, [0.9, 0.8])
    assert (seamed.placed, list(seamed.scores)) == (4, [0.9, 0.8, 0.0])


def test_bad_path_a_framed_seam_that_contradicts_the_grid_still_counts_against_it() -> None:
    """Scenarios: S-P20-BAD-STITCH-FRAMED"""
    plan = _framed_plan(3)
    found = [Seam(0, 1, "right", 20.0, 0.0, 0.9, 0.5, "strong"), Seam(1, 2, "right", 35.0, 0.0, 0.7, 0.5, "strong")]
    answer = bundle.confirmed(plan.cells, found, plan.cell)

    framed = autostitch._measures(plan, found, answer, by_frames=True)

    assert list(framed.scores) == [0.9, 0.0]


def test_bad_path_no_placed_sheet_has_no_cell() -> None:
    assert autostitch._cells_of({}, (10, 10)) == {}


@pytest.mark.parametrize(("offset", "size"), [((65.0, 0.0), (13, 4)), ((0.0, 65.0), (4, 13))])
def test_canvas_size_respects_the_limit_after_rounding(offset: tuple[float, float], size: tuple[int, int]) -> None:
    # Scaling the 85-pixel span by 13 / 85 rounds just above 13 before the canvas dimensions are rounded up.
    _tiles, measured = autostitch.tiles_of(_framed_plan(2), {0: (0.0, 0.0), 1: offset}, 13)

    assert measured == size
