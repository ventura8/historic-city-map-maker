"""Printed outer borders and unframed seams on adjoining bilevel atlas sheets."""

import cv2
import numpy
import pytest
from hcm_pipeline.placing.frame import content_box
from hcm_pipeline.placing.sheetwork import work_px


def _sheet() -> numpy.ndarray:
    page = numpy.full((240, 320), 255, numpy.uint8)
    page[20, 24:300] = 0
    page[20:220, 24] = 0
    return page


def test_a_four_sided_frame_is_trimmed_to_its_inside() -> None:
    page = _sheet()
    page[219, 24:300] = 0
    page[20:220, 299] = 0
    assert content_box(page) == (25, 21, 299, 219)


@pytest.mark.parametrize("turn", range(4))
def test_only_the_two_printed_sides_are_trimmed(turn: int) -> None:
    """Only the sides the border prints are trimmed.

    Scenarios: S-P20-HAPPY-ATLAS-PRINTED-SIDES
    """
    page = _sheet()
    page[20, 300:] = 0
    page[220:, 24] = 0
    expected = ((25, 21, 320, 240), (21, 0, 240, 295), (0, 0, 295, 219), (0, 25, 219, 320))
    assert content_box(numpy.rot90(page, turn)) == expected[turn]


def test_an_inner_grid_with_sparse_ink_beyond_it_keeps_the_seam() -> None:
    """An inner grid line is not taken for the border.

    Scenarios: S-P20-BAD-ATLAS-INNER-GRID
    """
    page = _sheet()
    page[205, 24:300] = 0
    page[20:220, 285] = 0
    page[100, 290:300] = 0
    page[210:220, 150] = 0
    assert content_box(page) == (25, 21, 300, 220)


def test_a_single_street_survives_margin_trimming() -> None:
    page = numpy.full((240, 320), 255, numpy.uint8)
    page[80, 60:240] = 0
    assert content_box(page) == (60, 80, 240, 81)


def _working_sheet(closed: bool, grid: bool = True) -> numpy.ndarray:
    """Thick, slightly tilted outer rules and thin inner grid at the four-sheet working size."""
    page = numpy.full((872, work_px(4)), 255, numpy.uint8)
    cv2.line(page, (52, 40), (1016, 46), 0, 5)
    cv2.line(page, (52, 40), (58, 864), 0, 5)
    if grid:
        cv2.line(page, (57, 716), (1016, 722), 0, 1)
        cv2.line(page, (920, 45), (926, 864), 0, 1)
    cv2.line(page, (700, 600), (1016, 820), 0, 1)
    if closed:
        cv2.line(page, (58, 864), (1016, 864), 0, 5)
        cv2.line(page, (1016, 46), (1016, 864), 0, 5)
    return page


@pytest.mark.parametrize("turn", range(4))
@pytest.mark.parametrize("mirror", [False, True])
def test_tilted_outer_rules_keep_the_last_grid_row_and_column(turn: int, mirror: bool) -> None:
    """Scenarios: S-P20-BAD-ATLAS-INNER-GRID"""
    page = _working_sheet(False)
    # Rotate the expected retained region along with the sheet, including every corner and handedness.
    retained = numpy.zeros_like(page)
    retained[55:856, 67:1008] = 1
    oriented = numpy.fliplr(page) if mirror else page
    expected = numpy.fliplr(retained) if mirror else retained
    oriented, expected = numpy.rot90(oriented, turn), numpy.rot90(expected, turn)
    left, top, right, bottom = content_box(oriented)
    assert expected[top:bottom, left:right].sum() == expected.sum()
    # Keeping the page wholesale would pass the seam check, but would leave the outer paper margins.
    outer = numpy.zeros_like(page)
    outer[:30, :] = 1
    outer[:, :42] = 1
    outer = numpy.rot90(numpy.fliplr(outer) if mirror else outer, turn)
    assert not outer[top:bottom, left:right].any()


@pytest.mark.parametrize("turn", range(4))
def test_a_thick_closed_frame_at_working_size_keeps_its_outer_crop(turn: int) -> None:
    """Scenarios: S-P20-HAPPY-ATLAS-PRINTED-SIDES"""
    expected = ((50, 38, 1016, 864), (38, 8, 864, 974), (8, 8, 974, 834), (8, 50, 834, 1016))
    assert content_box(numpy.rot90(_working_sheet(True), turn)) == pytest.approx(expected[turn], abs=10)


@pytest.mark.parametrize("turn", range(4))
def test_two_outer_rules_survive_when_reduction_loses_the_thin_grid(turn: int) -> None:
    """Scenarios: S-P20-HAPPY-ATLAS-PRINTED-SIDES"""
    page = _working_sheet(False, grid=False)
    page[2, 2] = 0  # Scanner dust must not turn a two-sided border into a whole-page fallback.
    expected = ((50, 38, 1024, 872), (38, 0, 872, 974), (0, 0, 974, 834), (0, 50, 834, 1024))
    assert content_box(numpy.rot90(page, turn)) == pytest.approx(expected[turn], abs=10)


@pytest.mark.parametrize("turn", range(4))
def test_scanner_marks_beyond_a_printed_border_do_not_extend_an_open_side(turn: int) -> None:
    """Scenarios: S-P20-BAD-ATLAS-INNER-GRID"""
    page = _working_sheet(False, grid=False)
    page[:, 964:] = 255
    page[2:6, 1016:1024] = 0
    expected = ((50, 38, 964, 868), (38, 60, 868, 974), (60, 4, 974, 834), (4, 50, 834, 964))
    assert content_box(numpy.rot90(page, turn)) == pytest.approx(expected[turn], abs=10)
