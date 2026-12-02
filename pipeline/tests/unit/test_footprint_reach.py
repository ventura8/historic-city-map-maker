"""How much of the city a scene's footprint holds (docs/research/M9-calibration.md §24)."""

from typing import Final

import pytest
from hcm_pipeline.geo import MercatorBox, to_mercator
from hcm_pipeline.georef.footprint_reach import footprint_note, footprint_reach

LEFT, BOTTOM = to_mercator(25.72, 44.15)
RIGHT, TOP = to_mercator(26.55, 44.74)
BUCHAREST: Final = MercatorBox(LEFT, BOTTOM, RIGHT, TOP)
# DS1103-1058DF028 (1968-05-05) and DS1011-1025DF085 (1964-10-07) as USGS gives them.
DF028: Final = ((43.966, 23.983), (44.3, 26.983), (44.433, 26.916), (44.116, 24.0))
DF085: Final = ((43.966, 24.05), (44.483, 27.533), (44.65, 27.45), (44.133, 24.033))
OVER: Final = ((44.0, 25.0), (44.0, 27.0), (45.0, 27.0), (45.0, 25.0))


def test_happy_path_a_footprint_over_the_whole_city_holds_all_of_it() -> None:
    """Scenarios: S-P06-HAPPY-FOOTPRINT-REACH"""
    share, distance = footprint_reach(OVER, BUCHAREST)

    assert share == pytest.approx(1.0)
    assert distance > 20_000
    assert "holds 100 % of the city window" in footprint_note(OVER, BUCHAREST)


def test_bad_path_a_strip_past_the_city_says_how_far_its_middle_lies_outside() -> None:
    """Scenarios: S-P06-BAD-FOOTPRINT-REACH"""
    share, distance = footprint_reach(DF028, BUCHAREST)

    assert 0.1 < share < 0.4
    assert distance < -5_000
    assert footprint_note(DF028, BUCHAREST).endswith("outside the frame's edge")
    assert footprint_reach(DF085, BUCHAREST)[1] > 0
