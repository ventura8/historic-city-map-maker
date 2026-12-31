"""A georeferenced file wider than a version's scan may be: shown shrunk, drawn at full size (`placing/embedded.py`, LESSONS 933)."""

from pathlib import Path

import pytest
from hcm_pipeline.jobs import Done
from hcm_pipeline.placing import embedded
from hcm_pipeline.rasters import open_raster
from hcm_pipeline.steps.place import PlaceStep

from tests.fakes.world import PipelineWorld
from tests.unit.placing_support import originals, series_context
from tests.unit.test_placing_embedded import SIZE, town_geotiff


def test_happy_path_a_plan_wider_than_a_scan_may_be_is_shown_shrunk_and_drawn_at_full_size(
    world: PipelineWorld, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenarios: S-P20-HAPPY-EMBEDDED-WIDE"""
    # The city's 1:500 plan of 1994 is 561,070 x 643,754 px; a version's scan holds at most 200,000 a side.
    monkeypatch.setattr(embedded, "MAX_SCAN_PIXELS", max(SIZE) // 2)
    ctx = series_context(world, tmp_path, ["wide.tif"], {"class": "georeferenced", "encoding": "grey"})
    town_geotiff(originals(ctx) / "wide.tif")

    assert isinstance(PlaceStep().run(ctx), Done)

    version = world.version()
    scan, suggested = version["scan"], version["suggestions"]
    assert isinstance(scan, dict)
    assert isinstance(suggested, dict)
    assert (scan["width"], scan["height"]) == (SIZE[0] // 2, SIZE[1] // 2)
    corners = suggested["pairs"]
    assert isinstance(corners, list)
    assert max(pair["pixel"]["x"] for pair in corners) == SIZE[0] // 2
    assert open_raster(ctx.local("warped.tif")).RasterXSize >= SIZE[0]


def test_bad_path_a_file_within_the_limit_keeps_every_pixel() -> None:
    """Scenarios: S-P20-BAD-EMBEDDED-WIDE-LIMIT"""
    assert embedded.scan_scale(200_000, 10) == 1.0
    assert embedded.scan_scale(10, 200_001) < 1.0
    assert round(643_754 * embedded.scan_scale(561_070, 643_754)) == 200_000
