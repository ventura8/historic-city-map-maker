"""Choose a full-resolution city segment on a long film after the reference search found no proof."""

import math
from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from typing import Final

import numpy

from hcm_pipeline.geo import FloatArray, MercatorBox
from hcm_pipeline.georef.corners import Assignment, Box, CityNotFoundError, crop_box
from hcm_pipeline.images import UInt8Array, resize

MIN_ASPECT: Final = 3
PREVIEW_SIDE: Final = 768
SENSORS: Final = {"KH-4", "KH-4A", "KH-4B", "KH-7"}


@dataclass(frozen=True)
class SegmentGuess:
    box: Box
    reason: str


def predicted(orientations: Sequence[Assignment], window: MercatorBox, size: tuple[int, int]) -> Iterator[SegmentGuess]:
    for each in orientations:
        try:
            box = crop_box(each, window, *size)
        except CityNotFoundError:
            continue
        yield SegmentGuess(box, f"USGS footprint, rotation {each.rotation}, mirrored {each.mirrored}")


def _starts(length: int, span: int) -> list[int]:
    return sorted({*range(0, length - span + 1, max(1, span // 4)), length - span})


def _sliding(size: tuple[int, int]) -> Iterator[SegmentGuess]:
    width, height = size
    dx, dy = min(width, height), max(1, height // 2)
    for y in _starts(height, dy):
        for x in _starts(width, dx):
            yield SegmentGuess((x, y, x + dx, y + dy), "missing footprint, preview texture density")


def _density(pixels: UInt8Array) -> FloatArray:
    factor = min(1.0, PREVIEW_SIDE / max(pixels.shape))
    thumb = resize(pixels, _thumbnail_size(pixels, factor)).astype(numpy.float32)
    edges = abs(numpy.diff(thumb, axis=1, prepend=thumb[:, :1])) + abs(numpy.diff(thumb, axis=0, prepend=thumb[:1]))
    return numpy.pad(edges.cumsum(axis=0, dtype=numpy.float64).cumsum(axis=1), ((1, 0), (1, 0)))


def _thumbnail_size(pixels: UInt8Array, factor: float) -> tuple[int, int]:
    return max(1, round(pixels.shape[1] * factor)), max(1, round(pixels.shape[0] * factor))


def choose_segment(pixels: UInt8Array, size: tuple[int, int], candidates: Sequence[SegmentGuess]) -> SegmentGuess | None:
    """Rank windows by mean absolute gradient, counting the end pixels even on a rounded preview."""
    sums = _density(pixels)
    width, height = size
    sx, sy = (sums.shape[1] - 1) / width, (sums.shape[0] - 1) / height

    def score(candidate: SegmentGuess) -> float:
        left, top, right, bottom = candidate.box
        x, y = math.floor(left * sx), math.floor(top * sy)
        u, v = min(sums.shape[1] - 1, math.ceil(right * sx)), min(sums.shape[0] - 1, math.ceil(bottom * sy))
        total: float = float(sums[v, u] - sums[y, u] - sums[v, x] + sums[y, x])
        area: int = int(max(1, (u - x) * (v - y)))
        return total / area

    best = max(candidates or _sliding(size), key=score)
    if score(best) <= 0:
        return None
    left, top, right, bottom = best.box
    mx, my = math.ceil((right - left) / 10), math.ceil((bottom - top) / 10)
    return SegmentGuess((max(0, left - mx), max(0, top - my), min(width, right + mx), min(height, bottom + my)), best.reason)
