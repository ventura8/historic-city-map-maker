"""The end of a panoramic strip its film starts at, from the camera letter and the footprint (docs/research/M9-calibration.md §19)."""

from typing import Final

from hcm_pipeline.calibrate.chain import Found
from hcm_pipeline.documents import Scene
from hcm_pipeline.geo import MercatorBox, to_mercator
from hcm_pipeline.georef.corners import Assignment, around, plausible
from hcm_pipeline.georef.film_end import col0_at_first, expected_first, expected_only, starts_at_first
from hcm_pipeline.steps.locate import _segment_candidates

# DS1026-2088DF095 (1965-11-03) as USGS gives it: Bucharest lies at its east end, the film's first column at its west end (read by eye).
DF095: Final = ((43.516, 23.05), (44.333, 26.333), (44.483, 26.216), (43.683, 23.016))
SIZE: Final = (108063, 7700)
LEFT, BOTTOM = to_mercator(25.72, 44.15)
RIGHT, TOP = to_mercator(26.55, 44.74)
BUCHAREST: Final = MercatorBox(LEFT, BOTTOM, RIGHT, TOP)
NONE: Final = Found(None, "none", None, (0, 0), None, ())


def _scene(entity_id: str) -> Scene:
    return Scene(entity_id, "1965-11-03", DF095, None)


def _orientations(scene: Scene) -> list[Assignment]:
    return plausible(*SIZE, around(scene.corner_quad(), BUCHAREST.middle_lng))


def test_happy_path_a_forward_corona_frame_starts_at_the_footprints_first_vertex() -> None:
    """Scenarios: S-P06-HAPPY-FILM-END"""
    scene = _scene("DS1026-2088DF095")
    rule = starts_at_first("KH-4A", scene.entity_id)
    ordered = expected_first(_orientations(scene), SIZE, scene.footprint, rule)

    assert rule is True
    assert col0_at_first(ordered[0], SIZE, DF095[0])
    assert starts_at_first("KH-9-pan", "D3C1207-300256A038") is False


def test_happy_path_the_city_segment_of_df095_is_its_east_end_not_the_busier_west() -> None:
    """Scenarios: S-P06-HAPPY-FILM-END"""
    candidates = _segment_candidates(_scene("DS1026-2088DF095"), BUCHAREST, SIZE, NONE, "KH-4A")

    assert candidates
    assert all(each.box[0] > SIZE[0] / 2 for each in candidates)


def test_happy_path_an_aft_frame_is_cut_at_the_other_end() -> None:
    """Scenarios: S-P06-HAPPY-FILM-END"""
    candidates = _segment_candidates(_scene("DS1026-2088DA095"), BUCHAREST, SIZE, NONE, "KH-4A")

    assert candidates
    assert all(each.box[2] < SIZE[0] / 2 for each in candidates)


def test_bad_path_no_camera_letter_or_another_sensor_keeps_both_ends_in_their_order() -> None:
    """Scenarios: S-P06-BAD-FILM-END-UNKNOWN"""
    scene = _scene("DS1026-2088DX095")
    orientations = _orientations(scene)

    assert starts_at_first("KH-4A", scene.entity_id) is None
    assert starts_at_first("KH-7", "DZB00403100090H018002") is None
    assert starts_at_first("KH-4A", "not-an-id") is None
    assert expected_first(orientations, SIZE, scene.footprint, None) == orientations
    assert expected_only(orientations, SIZE, (), True) == orientations
    candidates = _segment_candidates(scene, BUCHAREST, SIZE, NONE, "KH-4A")
    assert {each.box[0] > SIZE[0] / 2 for each in candidates} == {True, False}


def test_bad_path_a_rule_no_orientation_meets_keeps_them_all() -> None:
    """Scenarios: S-P06-BAD-FILM-END-UNKNOWN"""
    scene = _scene("DS1026-2088DF095")
    forward = [each for each in _orientations(scene) if col0_at_first(each, SIZE, DF095[0])]

    assert expected_only(forward, SIZE, scene.footprint, False) == forward
