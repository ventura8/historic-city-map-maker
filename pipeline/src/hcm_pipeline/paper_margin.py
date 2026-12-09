"""Remove exterior paper from the warp's alpha before building the preview, COG and tiles."""

from pathlib import Path
from tempfile import TemporaryFile
from typing import Final

import cv2
import numpy
from numpy.typing import NDArray

from hcm_pipeline.documents import Version
from hcm_pipeline.geo import to_mercator
from hcm_pipeline.images import UInt8Array
from hcm_pipeline.raster import gdal

EXTERIOR: Final = 2
WHITE: Final = 245
ROWS: Final = 128
HULL_PADDING: Final = 0.02
HULL_MIN_POINTS: Final = 3


def exterior(padded: UInt8Array) -> None:
    """Mark the connected paper with 2. A one-pixel ring of ones connects all four sides."""
    cv2.floodFill(padded, None, (0, 0), EXTERIOR, flags=4)


def candidates(dataset: gdal.Dataset, row: int, height: int) -> UInt8Array:
    """Transparent or near-white in every colour channel. A coloured line stops the fill."""
    width = dataset.RasterXSize
    alpha = dataset.GetRasterBand(dataset.RasterCount).ReadAsArray(0, row, width, height)
    white = numpy.ones(alpha.shape, dtype=bool)
    for index in range(1, dataset.RasterCount):
        values = dataset.GetRasterBand(index).ReadAsArray(0, row, width, height)
        limit = WHITE * (numpy.iinfo(values.dtype).max / 255)
        white &= values >= limit
    return numpy.asarray(white | (alpha == 0), dtype=numpy.uint8)


def hull_places(version: Version) -> list[tuple[float, float]]:
    """The enabled pairs' places in Web Mercator, or none when the version is not cut to its hull."""
    if version.margin_mode != "hull" or version.georef is None:
        return []
    return [to_mercator(point.lng, point.lat) for point in version.georef.gcps if point.enabled]


def hull_of(dataset: gdal.Dataset, version: Version) -> NDArray[numpy.int32] | None:
    """Enabled pairs in output pixels. Fewer than three distinct non-collinear points give no cut."""
    places = hull_places(version)
    if len(places) < HULL_MIN_POINTS:
        return None
    left, dx, _, top, _, dy = dataset.GetGeoTransform()
    pixels = numpy.rint([((x - left) / dx, (y - top) / dy) for x, y in places]).astype(numpy.int32)
    hull = numpy.asarray(cv2.convexHull(pixels), numpy.int32)
    return hull if cv2.contourArea(hull) > 0 else None


def cut_rows(dataset: gdal.Dataset, row: int, paper: UInt8Array, hull: NDArray[numpy.int32] | None) -> None:
    band = dataset.GetRasterBand(dataset.RasterCount)
    alpha = band.ReadAsArray(0, row, dataset.RasterXSize, paper.shape[0])
    alpha[paper == EXTERIOR] = 0
    if hull is not None:
        keep = numpy.zeros(paper.shape, numpy.uint8)
        points = hull - numpy.array([0, row], numpy.int32)
        padding = max(1, round(HULL_PADDING * min(dataset.RasterXSize, dataset.RasterYSize)))
        cv2.fillConvexPoly(keep, points, 1)
        cv2.polylines(keep, [points], True, 1, thickness=2 * padding)
        alpha[keep == 0] = 0
    band.WriteArray(alpha, 0, row)


def trim(dataset: gdal.Dataset, version: Version, directory: Path) -> None:
    height, width = dataset.RasterYSize, dataset.RasterXSize
    hull = hull_of(dataset, version)
    with TemporaryFile(dir=directory) as scratch:
        paper = numpy.memmap(scratch, dtype=numpy.uint8, mode="w+", shape=(height + 2, width + 2))
        paper[[0, -1], :] = 1
        paper[:, [0, -1]] = 1
        for row in range(0, height, ROWS):
            count = min(ROWS, height - row)
            paper[row + 1 : row + count + 1, 1:-1] = candidates(dataset, row, count)
        exterior(paper)
        for row in range(0, height, ROWS):
            count = min(ROWS, height - row)
            cut_rows(dataset, row, paper[row + 1 : row + count + 1, 1:-1], hull)


def margin_mode(version: Version) -> str:
    """The version's margin mode; an upload or an archive scan trims its edge by default, the rest nothing."""
    default = "edge" if version.source.get("kind") in {"upload", "archive"} else "off"
    return version.margin_mode or default


def has_alpha(dataset: gdal.Dataset) -> bool:
    band = dataset.GetRasterBand(dataset.RasterCount)
    return band.GetColorInterpretation() == gdal.GCI_AlphaBand and band.DataType in {gdal.GDT_Byte, gdal.GDT_UInt16}


def trim_paper(path: Path, version: Version) -> None:
    if margin_mode(version) == "off":
        return
    with gdal.Open(str(path), gdal.GA_Update) as dataset:
        if has_alpha(dataset):
            trim(dataset, version, path.parent)
