"""The city's area, the stated scale and the content's edges (lesson of 2026-12-06, docs/research/M20-import-local.md §27).

Live: the 1974-02 map and Borroczyn's 1852 plan were offered suggested pairs that agreed at 12-16 m about 15 km north of Bucharest
(Buftea, Otopeni): the city's `bounds` (the map's view, 25.72-26.55 E, 44.15-44.74 N) held both places. Pantea's 1921 plan got pins on
its neat line and title block. Each failure is reproduced here first, on synthetic data.
"""

import json
from dataclasses import replace
from pathlib import Path
from typing import Any

import cv2
import numpy
import pytest
from hcm_pipeline.documents import city_bounds
from hcm_pipeline.geo import MercatorBox, ground_scale, to_mercator
from hcm_pipeline.jobs import JobContext, Waiting
from hcm_pipeline.placing import coarse, fine, single
from hcm_pipeline.placing.city_guard import CITY_RADIUS_MAX_M, CITY_RADIUS_MIN_M, city_area, lands_in_city
from hcm_pipeline.placing.output import guarded
from hcm_pipeline.placing.replace_guard import OFF_PLACE
from hcm_pipeline.placing.series import SeriesJob, series_of
from hcm_pipeline.steps.place import PlaceStep

from tests.fakes.world import CITY, PipelineWorld
from tests.synthetic.scenes import CENTRE
from tests.synthetic.town import Drawing, draw_map, placement, town_lines, write_map
from tests.unit.placing_support import originals, series_context

# The live city's document of 2026-12-06: its bounds reach from Buftea to Oltenița.
LIVE_BUCHAREST = {"bounds": {"west": 25.72, "south": 44.15, "east": 26.55, "north": 44.74}, "center": {"lat": 44.427037, "lng": 26.085298}}


def box_around(lng: float, lat: float, width_m: float) -> MercatorBox:
    """A square footprint `width_m` wide on the ground around (lng, lat)."""
    x, y = to_mercator(lng, lat)
    half = width_m / 2 / ground_scale(lat)
    return MercatorBox(x - half, y - half, x + half, y + half)


def test_bad_path_bucharest_plans_locked_near_buftea_and_otopeni_lie_outside_the_city_area() -> None:
    """Scenarios: S-P20-BAD-OFF-CITY-AREA"""
    bounds = city_bounds(LIVE_BUCHAREST).mercator()
    buftea, otopeni = box_around(25.95, 44.57, 6000.0), box_around(26.07, 44.55, 6000.0)
    # The failure: by the bounds alone both placements lay in the city.
    assert lands_in_city(buftea, bounds)
    assert lands_in_city(otopeni, bounds)

    area = city_area(LIVE_BUCHAREST)

    assert area is not None
    assert area.radius_m == CITY_RADIUS_MAX_M
    for footprint in (buftea, otopeni):
        note = area.note(footprint)
        assert note is not None
        assert "km from the city's centre" in note
        assert "georeferencer" in note


def test_happy_path_district_city_and_region_maps_keep_their_place() -> None:
    """Scenarios: S-P20-HAPPY-CITY-AREA"""
    area = city_area(LIVE_BUCHAREST)
    assert area is not None
    assert area.note(box_around(26.08, 44.50, 2000.0)) is None
    assert area.note(box_around(26.10, 44.43, 12_000.0)) is None
    assert area.note(box_around(26.10, 44.45, 60_000.0)) is None
    # No centre: the bounds' middle; a small town's area is at least `CITY_RADIUS_MIN_M`.
    small = city_area({"bounds": {"west": 26.0, "south": 44.40, "east": 26.02, "north": 44.42}})
    assert small is not None
    assert small.radius_m == CITY_RADIUS_MIN_M
    assert small.note(box_around(26.01, 44.41, 1000.0)) is None
    assert city_area({"name": "no bounds"}) is None


def wide_city(world: PipelineWorld) -> None:
    """The test city with live-like bounds: 33 km around the world's centre on every side, and its centre."""
    path = f"cities/{CITY}"
    bounds = {"west": CENTRE[0] - 0.42, "south": CENTRE[1] - 0.3, "east": CENTRE[0] + 0.42, "north": CENTRE[1] + 0.3}
    world.store.seed(path, {**world.store.documents[path], "bounds": bounds, "center": {"lng": CENTRE[0], "lat": CENTRE[1]}})


def framed_map(ctx: JobContext, name: str) -> Path:
    """The synthetic town drawn with its neat line, and a title block in the top margin (Pantea's 1921 plan)."""
    drawing = Drawing(placement(5.2, 3.0, (550, 520)), (1100, 1040), "grey", street_px=5, wobble_px=2.0, margin_px=70)
    image = draw_map(town_lines(), drawing)
    for row in range(2):
        cv2.putText(image, "NOUL PLAN AL ORASULUI", (200, 30 + row * 25), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 0, 0), 2)
    target = originals(ctx) / name
    target.parent.mkdir(parents=True, exist_ok=True)
    write_map(target, image, grey=True)
    return target


def test_bad_path_a_plan_locked_15_km_north_inside_wide_bounds_waits_off_place(
    world: PipelineWorld, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenarios: S-P20-BAD-OFF-CITY-AREA"""
    ctx = series_context(world, tmp_path, ["Harti/1974-02.tif"], {"class": "single", "encoding": "grey"})
    framed_map(ctx, "Harti/1974-02.tif")
    wide_city(world)
    cx, cy = to_mercator(*CENTRE)
    # The search locked onto a street grid 15 km north of the city's centre, 5 m a working pixel.

    def wrong(job: JobContext, series: SeriesJob, drawn: single.Drawn, window: MercatorBox) -> single.Attempt:
        left, top, right, bottom = drawn.extent
        middle = ((left + right) / 2, (top + bottom) / 2)
        north = 15_000.0 / ground_scale(CENTRE[1])
        locked = numpy.array([[5.0, 0.0, cx - 5.0 * middle[0]], [0.0, -5.0, cy + north + 5.0 * middle[1]]])
        return single.Attempt(coarse.Coarse(locked, 1.0), None, None, True)

    monkeypatch.setattr(single, "attempt", wrong)

    result = PlaceStep().run(ctx)

    assert isinstance(result, Waiting)
    version = world.version()
    help_item = version["help"]
    assert isinstance(help_item, dict)
    assert help_item["reason"] == OFF_PLACE
    assert str(help_item["note"]).startswith("This map would land 1")
    assert "suggestions" not in version
    assert "archive" not in version


def test_bad_path_a_placement_off_the_stated_scale_is_refused(world: PipelineWorld, tmp_path: Path) -> None:
    """Scenarios: S-P20-BAD-OFF-CITY-AREA"""
    ctx = series_context(world, tmp_path, ["Harti/stated.tif"], {"class": "single", "encoding": "grey", "scaleDenominator": 20_000})
    path = originals(ctx) / "Harti/stated.tif"
    path.parent.mkdir(parents=True, exist_ok=True)
    write_map(path, draw_map(town_lines(), Drawing(placement(5.2, 0.0, (550, 520)), (1100, 1040), "grey")), grey=True, dpi=254)
    series = series_of(ctx)
    drawn = single.drawn_of(path, "stated")
    city = MercatorBox(*to_mercator(CENTRE[0] - 0.1, CENTRE[1] - 0.1), *to_mercator(CENTRE[0] + 0.1, CENTRE[1] + 0.1))
    known = single.known_metres_per_px(drawn, 20_000, fine.ground_of(city.bounds().middle_lat))
    assert known is not None

    def at(metres_per_px: float) -> numpy.ndarray:
        return numpy.array([[metres_per_px, 0.0, 0.0], [0.0, -metres_per_px, 0.0]])

    note = single.off_scale(series, drawn, at(known * 2.5), city)
    assert note is not None
    assert "2.5 times" in note
    assert single.off_scale(series, drawn, at(known * 1.2), city) is None
    unscaled = replace(series, scale=None)
    assert single.off_scale(unscaled, drawn, at(known * 9), city) is None


def test_bad_path_pins_never_sit_on_the_neat_line_or_the_title_block(world: PipelineWorld, tmp_path: Path) -> None:
    """Scenarios: S-P20-BAD-PINS-ON-FRAME"""
    ctx = series_context(world, tmp_path, ["Harti/pantea-1921.tif"], {"class": "single", "encoding": "grey"})
    path = framed_map(ctx, "Harti/pantea-1921.tif")

    drawn = single.drawn_of(path, "pantea-1921")

    assert len(drawn.junctions) > 20
    # The neat line lies 70 px in from every side of the scan, the title block above it.
    neat = 70 / drawn.scale + 6
    left, top, right, bottom = drawn.extent
    assert left >= 70 / drawn.scale - 2
    assert top >= 70 / drawn.scale - 2
    for points in (drawn.junctions, drawn.points):
        assert points[:, 0].min() > neat
        assert points[:, 1].min() > neat
        assert points[:, 0].max() < right - 6
        assert points[:, 1].max() < bottom - 6


def test_happy_path_spread_pairs_that_agree_are_offered_and_bunched_or_scattered_ones_are_not() -> None:
    """Scenarios: S-P20-HAPPY-SUGGESTIONS-VETTED, S-P20-BAD-PINS-ON-FRAME"""
    extent = (0.0, 0.0, 1000.0, 1000.0)
    grid = numpy.array([[x, y] for x in range(50, 1000, 100) for y in range(50, 1000, 100)], numpy.float64)
    matrix = numpy.array([[2.0, 0.0, 5000.0], [0.0, -2.0, 9000.0]])
    target = grid @ matrix[:, :2].T + matrix[:, 2]

    assert single.vetted(grid, target, extent, 100.0)
    bunched = grid[(grid[:, 0] < 300) & (grid[:, 1] < 300)]
    assert not single.vetted(bunched, bunched @ matrix[:, :2].T + matrix[:, 2], extent, 100.0)
    scattered = target + numpy.random.default_rng(7).uniform(-900.0, 900.0, target.shape)
    assert not single.vetted(grid, scattered, extent, 100.0)
    assert not single.vetted(numpy.zeros((0, 2)), numpy.zeros((0, 2)), extent, 100.0)
    assert not single.vetted(grid[:3], target[:3], (0.0, 0.0, 250.0, 60.0), 100.0)


def test_bad_path_any_matched_placement_outside_the_city_area_is_not_offered(world: PipelineWorld, tmp_path: Path) -> None:
    """Scenarios: S-P20-BAD-OFF-CITY-AREA"""
    ctx = series_context(world, tmp_path, ["Harti/atlas.tif"], {"class": "single", "encoding": "grey"})
    wide_city(world)
    far = box_around(CENTRE[0], CENTRE[1] + 0.135, 5000.0)
    near = box_around(CENTRE[0], CENTRE[1], 5000.0)

    note = guarded(ctx, far, "atlas")

    assert note is not None
    assert note.startswith("This map would land 1")
    assert guarded(ctx, near, "atlas") is None
    # A file's own georeference may cover the region: only the replacing guard judges it.
    assert guarded(ctx, far, "embedded") is None


SHARED_CASES = json.loads((Path(__file__).parents[1] / "contracts" / "city-area.json").read_text(encoding="utf-8"))["cases"]


@pytest.mark.parametrize("case", SHARED_CASES, ids=[case["name"] for case in SHARED_CASES])
def test_happy_path_the_shared_table_of_the_city_guard_the_admins_twin_answers_alike(case: dict[str, Any]) -> None:
    """Scenarios: S-P20-HAPPY-CITY-AREA-TWIN"""
    # The same rows are asserted by `landsInCity` in packages/shared/test/geo/city-area.test.ts.
    west, south, east, north = case["footprint"]
    (left, bottom), (right, top) = to_mercator(west, south), to_mercator(east, north)
    footprint = MercatorBox(left, bottom, right, top)
    bounds = city_bounds(case["city"]).mercator()
    area = city_area(case["city"])

    assert area is not None
    assert lands_in_city(footprint, bounds) is case["boundsOnly"]
    assert (lands_in_city(footprint, bounds) and area.note(footprint) is None) is case["lands"]


def test_bad_path_the_shared_table_holds_the_plans_the_bounds_alone_let_in_and_the_area_refuses() -> None:
    """Scenarios: S-P20-BAD-CITY-AREA-TWIN"""
    refused = [case["name"] for case in SHARED_CASES if case["boundsOnly"] and not case["lands"]]

    assert any("Buftea" in name for name in refused)
    assert any("Otopeni" in name for name in refused)
