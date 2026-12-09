"""Printed outer borders and unframed seams on adjoining bilevel atlas sheets."""

import numpy
import pytest
from hcm_pipeline.placing.frame import content_box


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
