"""Dated city layers through a local Earth Search stand-in and GDAL range reads."""

import json
from pathlib import Path

import httpx
import numpy as np
import pytest
from hcm_pipeline.geo import Bounds, to_lnglat
from hcm_pipeline.raster import gdal
from hcm_pipeline.rasters import GeoTiff, write_geotiff
from hcm_pipeline.runner import RunOutcome
from hcm_pipeline.sentinel import historical_layer
from hcm_pipeline.sentinel.catalog import search
from numpy.typing import NDArray

from tests.fakes.http import FakeHttpServer, Reply
from tests.fakes.world import CITY, JOB_ID, STAC_PATH, PipelineWorld, dig

BOUNDS = Bounds(0, 0, *to_lnglat(200, 100))


def _feature(server: FakeHttpServer, name: str, day: str) -> dict[str, object]:
    bands = {key: {"href": server.url(f"/{key}.tif"), "raster:bands": [{"scale": 0.001}]} for key in ("red", "green", "blue")}
    return {"id": name, "properties": {"datetime": f"{day}T08:00:00Z"}, "assets": {**bands, "scl": {"href": server.url(f"/{name}.tif")}}}


def _serve(server: FakeHttpServer, tmp: Path, name: str, pixels: NDArray[np.uint8]) -> None:
    path = write_geotiff(tmp / f"{name}.tif", GeoTiff([pixels], (0, 10, 0, 100, 0, -10)))
    server.serve(f"/{name}.tif", path.read_bytes())


def test_same_day_tiles(tmp_path: Path) -> None:
    """Scenarios: S-P35-HAPPY"""
    output = tmp_path / "cog.tif"
    with FakeHttpServer() as server, httpx.Client(base_url=server.root_url) as http:
        left = np.full((10, 20), 4, np.uint8)
        left[:, 10:] = 0
        _serve(server, tmp_path, "left", left)
        _serve(server, tmp_path, "right", np.fliplr(left))
        cloudy = np.full_like(left, 4)
        cloudy[0, 0] = 9
        _serve(server, tmp_path, "earlier", cloudy)
        for key, value in zip(("red", "green", "blue"), (20, 60, 100), strict=True):
            _serve(server, tmp_path, key, np.full_like(left, value))
        first = [_feature(server, "left", "2020-07-01"), _feature(server, "earlier", "2020-06-05")]
        server.enqueue("/search", Reply.json(json.dumps({"features": first, "links": [{"rel": "next", "href": "?page=2"}]})))
        server.enqueue("/search", Reply.json(json.dumps({"features": [_feature(server, "right", "2020-07-01")]})))
        assert historical_layer(http, BOUNDS, 2020, output) == "2020-07-01"
        assert server.requests[0].query["collections"] == "sentinel-2-l2a"
        assert server.requests[0].query["datetime"] == "2020-06-01T00:00:00Z/2020-08-31T23:59:59Z"
    with gdal.Open(str(output)) as ds:
        assert ds.GetMetadataItem("LAYOUT", "IMAGE_STRUCTURE") == "COG"
        assert ds.GetMetadataItem("ATTRIBUTION") == "Contains modified Copernicus Sentinel data 2020"
        assert ds.GetMetadataItem("LICENSE") == "CC-BY-4.0"
        assert ds.GetMetadataItem("SOURCE") == "Copernicus Sentinel-2 (ESA)"
        pixels = ds.ReadAsArray()
        assert pixels.shape == (3, 10, 20)
        np.testing.assert_array_equal(pixels[:, 5, 15], [17, 51, 85])


@pytest.mark.parametrize("value", [0, 9])
def test_incomplete_or_five_percent(tmp_path: Path, value: int) -> None:
    """Scenarios: S-P35-BAD"""
    output = tmp_path / "cog.tif"
    with FakeHttpServer() as server, httpx.Client(base_url=server.root_url) as http:
        scl = np.full((10, 20), 4, np.uint8)
        scl[:, 0] = value
        _serve(server, tmp_path, "tile", scl)
        server.enqueue("/search", Reply.json(json.dumps({"features": [_feature(server, "tile", "2020-08-05")]})))
        with pytest.raises(ValueError, match="less than 5% cloud"):
            historical_layer(http, BOUNDS, 2020, output)
    assert not output.exists()


def test_southern_calendar_year() -> None:
    with FakeHttpServer() as server, httpx.Client(base_url=server.root_url) as http:
        server.enqueue("/search", Reply.json('{"features":[]}'))
        server.enqueue("/search", Reply.json('{"features":[]}'))
        assert search(http, Bounds(20, -35, 21, -34), 2020) == {}
        assert [request.query["datetime"] for request in server.requests] == [
            "2020-01-01T00:00:00Z/2020-02-29T23:59:59Z",
            "2020-12-01T00:00:00Z/2020-12-31T23:59:59Z",
        ]


def test_sentinel_job_registers_the_selected_acquisition(world: PipelineWorld, tmp_path: Path) -> None:
    world.seed_city()
    world.store.update(f"cities/{CITY}", {"bounds": BOUNDS.as_record(12)})
    world.seed_job(JOB_ID, "sentinel-import", {"year": 2020})
    world.store.seed(world.version_path(), {"layerId": "sentinel-2-2020", "origin": "sentinel", "state": "processing", "year": 2020})
    pixels = np.full((10, 20), 4, np.uint8)
    for name in ("red", "green", "blue", "clear"):
        _serve(world.http, tmp_path, name, pixels)
    feature = _feature(world.http, "clear", "2020-07-12")
    world.http.enqueue(f"{STAC_PATH}/search", Reply.json(json.dumps({"features": [feature]})))

    assert world.run() is RunOutcome.DONE
    assert world.job()["status"] == "awaiting_approval"
    assert world.version()["layerId"] == "sentinel-2-2020-07-12"
    assert world.version()["date"] == "2020-07-12"
    assert world.version()["label"] == {"ro": "Sentinel-2, 2020-07-12", "en": "Sentinel-2, 2020-07-12"}


@pytest.mark.parametrize(
    ("reply", "code"),
    [
        (Reply.json('{"features":[]}'), "apiError.imagery.noSummerScene"),
        (Reply.json('{"message":"unavailable"}', status=503), "apiError.imagery.referenceUnavailable"),
    ],
)
def test_bad_path_failed_catalogue_is_reported_on_the_job(world: PipelineWorld, reply: Reply, code: str) -> None:
    world.seed_city()
    world.seed_job(JOB_ID, "sentinel-import", {"year": 2020})
    world.store.seed(world.version_path(), {"layerId": "sentinel-2-2020", "origin": "sentinel", "state": "processing", "year": 2020})
    world.http.enqueue(f"{STAC_PATH}/search", reply)

    assert world.run() is RunOutcome.FAILED
    assert dig(world.job(), "error", "code") == code
    assert world.version()["state"] == "failed"
    assert "date" not in world.version()
