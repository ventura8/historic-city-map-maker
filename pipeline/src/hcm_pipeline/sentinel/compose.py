"""Select by cloud over the output grid and render every band from the selected pixel's tile."""

from dataclasses import dataclass
from pathlib import Path
from tempfile import TemporaryDirectory

import httpx
import numpy as np
from numpy.typing import NDArray

from hcm_pipeline.geo import Bounds, ground_scale
from hcm_pipeline.raster import gdal
from hcm_pipeline.rasters import WEB_MERCATOR, GeoTiff, write_geotiff
from hcm_pipeline.sentinel.catalog import Asset, Tile, search

CLOUD_LIMIT = 5
GROUND_PIXEL_M = 10
WHITE_REFLECTANCE = 0.30
SOURCE = "Copernicus Sentinel-2 (ESA)"


def _window(href: str, bounds: Bounds) -> gdal.Dataset:
    resolution = GROUND_PIXEL_M / ground_scale((bounds.south + bounds.north) / 2)
    return gdal.Warp(
        "",
        f"/vsicurl/{href}",
        format="MEM",
        dstSRS=f"EPSG:{WEB_MERCATOR}",
        outputBoundsSRS="EPSG:4326",
        outputBounds=(bounds.west, bounds.south, bounds.east, bounds.north),
        xRes=resolution,
        yRes=resolution,
        resampleAlg="near",
        srcNodata=0,
        dstNodata=0,
    )


@dataclass(frozen=True)
class Mosaic:
    day: str
    tiles: list[Tile]
    owner: NDArray[np.int32]
    transform: gdal.GeoTransform
    cloud: float


def _quality(scl: NDArray[np.generic]) -> NDArray[np.uint8]:
    quality = np.full(scl.shape, 2, np.uint8)
    quality[np.isin(scl, [0, 1])] = 0
    quality[np.isin(scl, [3, 8, 9, 10])] = 1
    return quality


def _score(day: str, tiles: list[Tile], bounds: Bounds) -> Mosaic | None:
    ordered = sorted(tiles, key=lambda tile: tile.identifier)
    with _window(ordered[0].scl, bounds) as dataset:
        transform = dataset.GetGeoTransform()
        quality = _quality(dataset.ReadAsArray())
    owner = np.zeros(quality.shape, np.int32)
    for index, tile in enumerate(ordered[1:], start=1):
        with _window(tile.scl, bounds) as dataset:
            incoming = _quality(dataset.ReadAsArray())
        owner[incoming > quality] = index
        np.maximum(quality, incoming, out=quality)
    if np.any(quality == 0):
        return None
    pct = float(100 * np.mean(quality == 1))
    return Mosaic(day, ordered, owner, transform, pct) if pct < CLOUD_LIMIT else None


def _channel(asset: Asset, bounds: Bounds) -> NDArray[np.uint8]:
    with _window(asset.href, bounds) as dataset:
        reflectance = dataset.ReadAsArray() * asset.scale + asset.offset
    return np.asarray(np.clip(np.rint(reflectance * 255 / WHITE_REFLECTANCE), 0, 255), np.uint8)


def _write(mosaic: Mosaic, bounds: Bounds, output: Path) -> None:
    rgb = [np.zeros(mosaic.owner.shape, np.uint8) for _ in range(3)]
    for index, tile in enumerate(mosaic.tiles):
        selected = mosaic.owner == index
        for channel, asset in zip(rgb, tile.bands, strict=True):
            np.copyto(channel, _channel(asset, bounds), where=selected)
    with TemporaryDirectory(dir=output.parent) as temp:
        raw = write_geotiff(Path(temp) / "rgb.tif", GeoTiff(rgb, mosaic.transform))
        cog = Path(temp) / "cog.tif"
        with gdal.Open(str(raw), gdal.GA_Update) as dataset:
            dataset.SetMetadataItem("SOURCE", SOURCE)
            dataset.SetMetadataItem("LICENSE", "CC-BY-4.0")
            dataset.SetMetadataItem("ATTRIBUTION", f"Contains modified Copernicus Sentinel data {mosaic.day[:4]}")
            dataset.SetMetadataItem("ACQUISITION_DATE", mosaic.day)
        gdal.Translate(str(cog), str(raw), format="COG", creationOptions=["COMPRESS=DEFLATE"]).Close()
        cog.replace(output)


class NoSummerSceneError(ValueError):
    """No acquisition meets the city coverage and cloud limits for the selected year."""


def historical_layer(http: httpx.Client, bounds: Bounds, year: int, output: Path) -> str:
    """Atomically write a publishable COG and return its UTC acquisition date."""
    days = search(http, bounds, year)
    candidates = (_score(day, days[day], bounds) for day in sorted(days))
    best = min((item for item in candidates if item is not None), key=lambda item: item.cloud, default=None)
    if best is None:
        raise NoSummerSceneError(f"No summer acquisition covers the city with less than 5% cloud in {year}")
    _write(best, bounds, output)
    return best.day
