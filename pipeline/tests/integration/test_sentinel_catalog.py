"""Catalogue pagination and radiometry at the public search boundary."""

import httpx
import pytest
from hcm_pipeline.geo import Bounds
from hcm_pipeline.sentinel.catalog import Asset, search

BOUNDS = Bounds(25, 44, 26, 45)
ROOT = "https://earth-search.aws.element84.com/v1"


def feature(day: str, corrected: bool) -> dict[str, object]:
    assets = {
        key: {"href": f"https://8.8.8.8/{key}.tif", "raster:bands": [{"scale": 0.001, "offset": -0.1}]} for key in ("red", "green", "blue")
    }
    return {
        "id": day,
        "properties": {"datetime": f"{day}T08:00:00Z", "earthsearch:boa_offset_applied": corrected},
        "assets": {**assets, "scl": {"href": "https://8.8.8.8/scl.tif"}},
    }


@pytest.mark.parametrize(("corrected", "offset"), [(False, -0.1), (True, 0.0)])
def test_happy_path_uses_band_metadata_and_ignores_outside_summer(corrected: bool, offset: float) -> None:
    def respond(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v1/search"
        return httpx.Response(200, json={"features": [feature("2020-07-12", corrected), feature("2020-05-01", corrected)]})

    with httpx.Client(transport=httpx.MockTransport(respond)) as http:
        days = search(http, BOUNDS, 2020)
    assert list(days) == ["2020-07-12"]
    assert days["2020-07-12"][0].bands[0] == Asset("https://8.8.8.8/red.tif", 0.001, offset)


@pytest.mark.parametrize("link", ["https://other.example/search", "/v1/collections"])
def test_bad_path_rejects_pagination_outside_search(link: str) -> None:
    def respond(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"features": [], "links": [{"rel": "self", "href": ROOT}, {"rel": "next", "href": link}]})

    with httpx.Client(transport=httpx.MockTransport(respond)) as http, pytest.raises(ValueError, match="pagination address"):
        search(http, BOUNDS, 2020)


def test_bad_path_repeated_page_stops_instead_of_looping() -> None:
    requests: list[httpx.Request] = []

    def respond(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(200, json={"features": [], "links": [{"rel": "next", "href": str(request.url)}]})

    with httpx.Client(transport=httpx.MockTransport(respond)) as http, pytest.raises(ValueError, match="repeated a page"):
        search(http, BOUNDS, 2020)
    assert len(requests) == 2
