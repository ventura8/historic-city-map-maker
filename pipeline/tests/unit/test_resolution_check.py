"""The resolution check of an archive version (`resolution_check.py`, M20 §30): the 1:2000 plan of 1994, published from a mosaic in
which each of 514 original sheets had been shrunk to about 1000 px, reproduced first."""

from dataclasses import replace
from pathlib import Path

import pytest
from hcm_pipeline import resolution_check
from hcm_pipeline.geo import ground_scale, to_mercator
from hcm_pipeline.jobs import JobContext
from hcm_pipeline.native_resolution import publish_warped
from hcm_pipeline.raster import gdal

from tests.fakes.world import CITY, LAYER_ID, PipelineWorld
from tests.unit.placing_support import series_context

LIVE = "v-live-0001"
LAT, LNG = 44.43, 26.1
SINGLE = {"class": "single", "encoding": "grey", "scaleDenominator": 2000}


def archive_context(world: PipelineWorld, tmp_path: Path, params: dict[str, object]) -> JobContext:
    ctx = series_context(world, tmp_path, ["Harti/plan.tif"], params)
    ctx.version = replace(ctx.version, origin="archive")
    return ctx


def warped(tmp_path: Path, ground_mpp: float) -> Path:
    """A north-up EPSG:3857 picture over Bucharest whose pixel covers `ground_mpp` metres on the ground."""
    path = tmp_path / "warped.tif"
    driver = gdal.GetDriverByName("GTiff")
    assert driver is not None
    dataset = driver.Create(str(path), 8, 8, 1)
    assert dataset is not None
    pixel = ground_mpp / ground_scale(LAT)
    left, top = to_mercator(LNG, LAT)
    dataset.SetGeoTransform((left, pixel, 0.0, top, 0.0, -pixel))
    dataset.Close()
    return path


def with_live(world: PipelineWorld, sheets: int, mpp: float) -> None:
    """The layer's live version: placed from `sheets` sheets, measured at `mpp` ground metres a pixel."""
    record: dict[str, object] = {**world.version(), "state": "published"}
    record["source"] = {"kind": "archive", "archiveId": "a", "seriesId": "s", "sheetCount": sheets}
    record["nativeResolution"] = {"metresPerPixel": mpp, "crsMetresPerPixel": mpp * 1.4, "width": 9, "height": 9}
    world.store.seed(world.version_path(LIVE), record)
    world.store.seed(f"cities/{CITY}/layers/{LAYER_ID}", {"currentVersion": LIVE})


def warnings(ctx: JobContext, monkeypatch: pytest.MonkeyPatch) -> list[str]:
    said: list[str] = []
    monkeypatch.setattr(ctx.log, "warn", lambda message, step=None: said.append(message))
    return said


def test_expected_pixel_and_the_coarse_limit_of_a_1_to_2000_plan() -> None:
    assert resolution_check.expected_mpp(2000) == pytest.approx(0.169, abs=0.001)
    assert not resolution_check.coarse_for_scale(0.3, 2000)
    assert resolution_check.coarse_for_scale(0.35, 2000)
    assert resolution_check.coarse_for_scale(1.0, 2000)


def test_happy_path_a_full_resolution_sheet_raises_nothing(world: PipelineWorld, tmp_path: Path) -> None:
    """Scenarios: S-P20-HAPPY-FULL-RESOLUTION"""
    ctx = archive_context(world, tmp_path, SINGLE)
    with_live(world, 1, 0.2)

    publish_warped(ctx, warped(tmp_path, 0.17))

    measured = world.version()["nativeResolution"]
    assert isinstance(measured, dict)
    assert measured["metresPerPixel"] == pytest.approx(0.17)
    assert measured["expectedMetresPerPixel"] == pytest.approx(0.1693, abs=0.0001)
    assert "concerns" not in measured


def test_bad_path_the_1994_mosaic_names_every_concern(world: PipelineWorld, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Scenarios: S-P20-BAD-COARSE-FOR-SCALE"""
    ctx = archive_context(world, tmp_path, SINGLE)
    said = warnings(ctx, monkeypatch)
    with_live(world, 514, 0.17)

    publish_warped(ctx, warped(tmp_path, 1.02))

    measured = world.version()["nativeResolution"]
    assert isinstance(measured, dict)
    assert measured["concerns"] == ["coarse-for-scale", "one-for-series", "coarser-than-live"]
    assert len(said) == 3
    assert said[0] == f"resolution coarse-for-scale: 1.02 m/px, 1:2000 expects 0.17 m/px, live version {LIVE}"


def test_bad_path_a_coarse_map_with_no_live_version_still_says_so(world: PipelineWorld, tmp_path: Path) -> None:
    """Scenarios: S-P20-BAD-COARSE-FOR-SCALE"""
    ctx = archive_context(world, tmp_path, SINGLE)

    found = resolution_check.check(ctx, 1.0)

    assert found.concerns == ("coarse-for-scale",)
    assert found.as_record() == {"expectedMetresPerPixel": 0.1693, "concerns": ["coarse-for-scale"]}


def test_a_series_of_sheets_replacing_a_series_and_a_map_of_no_scale(world: PipelineWorld, tmp_path: Path) -> None:
    ctx = archive_context(world, tmp_path, {"class": "grid", "encoding": "grey", "sheets": 2})
    with_live(world, 514, 0.17)

    found = resolution_check.check(ctx, 0.2)

    assert found == resolution_check.ResolutionCheck(None, ())
    assert found.as_record() == {}


def test_a_smaller_copy_of_the_live_version_counts_even_without_a_scale(world: PipelineWorld, tmp_path: Path) -> None:
    ctx = archive_context(world, tmp_path, {"class": "single", "encoding": "grey"})
    with_live(world, 1, 0.17)

    assert resolution_check.check(ctx, 0.5).concerns == ("coarser-than-live",)
    assert resolution_check.check(ctx, 0.2).concerns == ()


def test_a_usgs_frame_is_never_checked(world: PipelineWorld, tmp_path: Path) -> None:
    ctx = archive_context(world, tmp_path, SINGLE)
    ctx.version = replace(ctx.version, origin="usgs")

    assert resolution_check.check(ctx, 5.0) == resolution_check.ResolutionCheck(None, ())


def test_live_concerns_read_only_what_the_live_version_holds() -> None:
    assert resolution_check.live_concerns({"sheets": 1}, 1.0, {}) == []
    assert resolution_check.live_concerns({"sheets": 1}, 1.0, {"source": "x", "nativeResolution": {"metresPerPixel": True}}) == []
    assert resolution_check.live_concerns({"sheets": 1}, 1.0, {"source": {"sheetCount": 2}}) == ["one-for-series"]
