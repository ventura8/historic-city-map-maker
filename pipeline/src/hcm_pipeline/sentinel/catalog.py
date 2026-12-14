"""Earth Search acquisitions grouped by UTC date for a historical summer layer."""

from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any
from urllib.parse import urljoin

import httpx

from hcm_pipeline.config import DEFAULT_STAC_URL, LOOPBACK_HOSTS
from hcm_pipeline.geo import Bounds
from hcm_pipeline.stac import COLLECTION, SEARCH_LIMIT
from hcm_pipeline.urlguard import check_data_url, check_emulated_url

RGB = ("red", "green", "blue")


@dataclass(frozen=True)
class Asset:
    href: str
    scale: float
    offset: float


@dataclass(frozen=True)
class Tile:
    identifier: str
    scl: str
    bands: tuple[Asset, ...]


def _band(asset: dict[str, Any], corrected: bool, guard: Callable[[str], str]) -> Asset:
    metadata = asset.get("raster:bands", [{}])[0]
    offset = 0 if corrected else metadata.get("offset", 0)
    return Asset(guard(asset["href"]), float(metadata.get("scale", 0.0001)), float(offset))


def _tile(feature: dict[str, Any], guard: Callable[[str], str]) -> Tile:
    assets = feature["assets"]
    corrected = feature["properties"].get("earthsearch:boa_offset_applied", False)
    return Tile(feature["id"], guard(assets["scl"]["href"]), tuple(_band(assets[key], corrected, guard) for key in RGB))


def _summer(bounds: Bounds, year: int) -> list[tuple[date, date]]:
    if bounds.south + bounds.north >= 0:
        return [(date(year, 6, 1), date(year, 8, 31))]
    return [(date(year, 1, 1), date(year, 3, 1) - timedelta(days=1)), (date(year, 12, 1), date(year, 12, 31))]


def _next_link(page: dict[str, Any]) -> str | None:
    return next((entry["href"] for entry in page.get("links", []) if entry["rel"] == "next"), None)


def _pages(http: httpx.Client, params: dict[str, str], root: str) -> list[dict[str, Any]]:
    url = f"{root}/search"
    response = http.get(url, params=params)
    features: list[dict[str, Any]] = []
    visited = set()
    while str(response.url) not in visited:
        visited.add(str(response.url))
        page = response.raise_for_status().json()
        features.extend(page["features"])
        link = _next_link(page)
        if link is None:
            return features
        following = urljoin(str(response.url), link)
        if following.partition("?")[0] != url:
            raise ValueError("Unexpected Earth Search pagination address")
        response = http.get(following)
    raise ValueError("Earth Search repeated a page")


def _endpoint(http: httpx.Client) -> tuple[str, Callable[[str], str]]:
    if http.base_url.host in LOOPBACK_HOSTS:
        return str(http.base_url).rstrip("/"), check_emulated_url
    return DEFAULT_STAC_URL, check_data_url


def search(http: httpx.Client, bounds: Bounds, year: int) -> dict[str, list[Tile]]:
    days: defaultdict[str, list[Tile]] = defaultdict(list)
    root, guard = _endpoint(http)
    for start, end in _summer(bounds, year):
        params = {
            "collections": COLLECTION,
            "bbox": ",".join(map(str, (bounds.west, bounds.south, bounds.east, bounds.north))),
            "datetime": f"{start}T00:00:00Z/{end}T23:59:59Z",
            "limit": str(SEARCH_LIMIT),
        }
        for feature in _pages(http, params, root):
            when = date.fromisoformat(feature["properties"]["datetime"][:10])
            if start <= when <= end:
                days[when.isoformat()].append(_tile(feature, guard))
    return dict(days)
