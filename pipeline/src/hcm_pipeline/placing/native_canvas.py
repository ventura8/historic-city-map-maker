"""Render the recorded layout from the original sheets, in bounded windows in native scan pixels."""

from collections.abc import Iterator, Sequence
from pathlib import Path

import cv2
import numpy

from hcm_pipeline.placing import fullres
from hcm_pipeline.placing.geometry import FloatArray
from hcm_pipeline.placing.raster_io import RGB, normalised
from hcm_pipeline.placing.streets import grey_of
from hcm_pipeline.raster import gdal
from hcm_pipeline.rasters import GTIFF_OPTIONS, driver_of

WINDOW = 256


def _density(part: fullres.Part) -> float:
    """The greatest number of scan pixels per layout pixel along either axis of the placed sheet."""
    inverse = numpy.linalg.inv(part.matrix)
    points = part.quad()
    original = fullres.apply(inverse, points)
    return max(float(numpy.linalg.norm(fullres.apply(inverse, points + axis) - original, axis=1).max()) for axis in numpy.eye(2))


def _windows(polygon: FloatArray, size: tuple[int, int]) -> Iterator[fullres.Box]:
    """Windows on the canvas's 256 px tiles: each window rewrites one compressed tile once, never straddling four."""
    left, top = numpy.maximum(0, numpy.floor(polygon.min(axis=0)).astype(int)) // WINDOW * WINDOW
    right, bottom = numpy.minimum(size, numpy.ceil(polygon.max(axis=0)).astype(int))
    for y in range(top, bottom, WINDOW):
        for x in range(left, right, WINDOW):
            yield x, y, min(right, x + WINDOW), min(bottom, y + WINDOW)


def _sample(source: gdal.Dataset, inverse: FloatArray, window: fullres.Box) -> numpy.ndarray:
    x, y, right, bottom = window
    rows, cols = numpy.ogrid[y:bottom, x:right]
    u, v = cols + 0.5, rows + 0.5
    denominator = inverse[2, 0] * u + inverse[2, 1] * v + inverse[2, 2]

    def axis(which: int, limit: int) -> tuple[int, int, numpy.ndarray]:
        line = inverse[which]
        mapped = (line[0] * u + line[1] * v + line[2]) / denominator - 0.5
        coords = numpy.clip(mapped, 0, limit - 1)
        first = int(numpy.floor(coords.min()))
        return first, int(numpy.ceil(coords.max())) - first + 1, numpy.rint(coords - first).astype(numpy.intp)

    left, width, columns = axis(0, source.RasterXSize)
    top, height, lines = axis(1, source.RasterYSize)
    planes = []
    for band in range(1, source.RasterCount + 1):
        pixels = source.GetRasterBand(band).ReadAsArray(left, top, width, height)
        planes.append(pixels[lines, columns])
    return numpy.dstack(planes)


def _mask(polygon: FloatArray, window: fullres.Box) -> numpy.ndarray:
    x, y, right, bottom = window
    mask = numpy.zeros((bottom - y, right - x), numpy.uint8)
    cv2.fillConvexPoly(mask, numpy.rint(polygon - (x, y)).astype(numpy.int32), 1)
    return mask.astype(bool)


def _owners(polygon: FloatArray, neighbours: Sequence[FloatArray], window: fullres.Box) -> numpy.ndarray:
    """Cut a hard seam only where both sheets actually cover the same pixels."""
    mask = _mask(polygon, window)
    if not neighbours:
        return mask
    x, y, right, bottom = window
    rows, cols = numpy.ogrid[y:bottom, x:right]
    centre = polygon.mean(axis=0)
    distance = (cols + 0.5 - centre[0]) ** 2 + (rows + 0.5 - centre[1]) ** 2
    for neighbour in neighbours:
        cx, cy = neighbour.mean(axis=0)
        closer = (cols + 0.5 - cx) ** 2 + (rows + 0.5 - cy) ** 2 < distance
        mask &= ~(closer & _mask(neighbour, window))
    return mask


def _paste(output: gdal.Dataset, part: fullres.Part, neighbours: Sequence[FloatArray], size: tuple[int, int]) -> None:
    polygon = part.quad()
    inverse = numpy.linalg.inv(part.matrix)
    vrt = normalised(part.path)
    try:
        with gdal.Open(vrt) as source:
            for window in _windows(polygon, size):
                pixels = _sample(source, inverse, window)
                _write(output, pixels, _owners(polygon, neighbours, window), window)
    finally:
        gdal.Unlink(vrt)


def _write(output: gdal.Dataset, pixels: numpy.ndarray, mask: numpy.ndarray, window: fullres.Box) -> None:
    x, y, right, bottom = window
    if output.RasterCount == 1 and pixels.shape[2] == RGB:
        pixels = grey_of(pixels)[:, :, None]
    for index in range(output.RasterCount):
        band = output.GetRasterBand(index + 1)
        region = band.ReadAsArray(x, y, right - x, bottom - y)
        numpy.copyto(region, pixels[:, :, min(index, pixels.shape[2] - 1)], where=mask)
        band.WriteArray(region, x, y)


def _bounds(quads: Sequence[FloatArray]) -> tuple[FloatArray, FloatArray]:
    """Every sheet's bounding box at once, so finding neighbours is one comparison per sheet, not one per pair."""
    return numpy.array([quad.min(axis=0) for quad in quads]), numpy.array([quad.max(axis=0) for quad in quads])


def _neighbours(quads: Sequence[FloatArray], low: FloatArray, high: FloatArray, index: int) -> list[FloatArray]:
    overlap = numpy.all((low < high[index]) & (high > low[index]), axis=1)
    overlap[index] = False
    return [quads[int(other)] for other in numpy.flatnonzero(overlap)]


def _paste_parts(output: gdal.Dataset, parts: Sequence[fullres.Part], size: tuple[int, int]) -> None:
    quads = [part.quad() for part in parts]
    low, high = _bounds(quads)
    for index, part in enumerate(parts):
        _paste(output, part, _neighbours(quads, low, high, index), size)


def _native_size(record: fullres.Recorded) -> tuple[float, tuple[int, int]]:
    factor = max(1.0, *(_density(part) for part in record.parts))
    return factor, (round(record.size[0] * factor), round(record.size[1] * factor))


def planned_size(record: fullres.Recorded) -> tuple[int, int]:
    """The canvas's width and height at native resolution: what `render` would write."""
    return _native_size(record)[1]


def planned_bytes(record: fullres.Recorded, colour: bool) -> int:
    """The canvas's pixels at native resolution, a byte a band: what `render` may write at most (`scratch`)."""
    _factor, (width, height) = _native_size(record)
    return width * height * (RGB if colour else 1)


def render(target: Path, record: fullres.Recorded, colour: bool) -> float:
    """Write a native tiled TIFF and its matching parts record, returning native pixels per layout pixel. The windows are on the
    TIFF's tiles; no file but `target` and its sidecar is written (each sheet is an in-memory VRT, unlinked once pasted)."""
    factor, size = _native_size(record)
    parts = record.on(size)
    bands = RGB if colour else 1
    with driver_of("GTiff").Create(str(target), *size, bands, gdal.GDT_Byte, list(GTIFF_OPTIONS)) as output:
        for band in range(1, bands + 1):
            output.GetRasterBand(band).Fill(255)
        _paste_parts(output, parts, size)
    fullres.write_parts(target, parts, size)
    return factor
