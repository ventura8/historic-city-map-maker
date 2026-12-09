"""Quarter numbering on Bucharest's IPB 1:500 plan."""

from pathlib import Path

import numpy
from hcm_pipeline.archive.grammar import parse
from hcm_pipeline.placing.grid import Rectified, quarter_order
from hcm_pipeline.placing.gridscheme import QUARTER_ORDERS, CityGrid
from hcm_pipeline.placing.series import Sheet


def ipb_sheets() -> list[Rectified]:
    """Four sheets cut from one drawing, with a different line crossing each internal seam."""
    plan = numpy.full((128, 128), 255, numpy.uint8)
    plan[16:19, 40:88] = 0
    plan[99:102, 40:88] = 0
    plan[40:88, 24:27] = 0
    plan[40:88, 112:115] = 0
    sheets = []
    for quarter, (y, x) in enumerate(((0, 0), (0, 64), (64, 64), (64, 0)), start=1):
        name = f"13B{quarter}.tif"
        cell = parse(name)
        assert cell is not None
        sheets.append(Rectified(Sheet(Path(name), name, None), cell, numpy.zeros((4, 2)), plan[y : y + 64, x : x + 64]))
    return sheets


def test_ipb_quarters_follow_the_seams_clockwise_from_the_northwest() -> None:
    """IPB quarters numbered clockwise from the northwest are laid out by their seams.

    Scenarios: S-P20-HAPPY-QUARTER-CLOCKWISE
    """
    order = quarter_order(ipb_sheets(), CityGrid())

    assert QUARTER_ORDERS[order] == ((0, 0), (1, 0), (1, 1), (0, 1))


def test_two_top_quarters_tie_with_clockwise_and_keep_the_row_order() -> None:
    """A tie between the row and the clockwise order keeps the row order.

    Scenarios: S-P20-BAD-QUARTER-TIE
    """
    assert quarter_order(ipb_sheets()[:2], CityGrid()) == 0
