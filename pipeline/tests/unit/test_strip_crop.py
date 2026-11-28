"""City-segment regressions using the reported film extents and synthetic geographic corners."""

import numpy
import pytest
from hcm_pipeline.geo import MercatorBox, to_lnglat, to_mercator
from hcm_pipeline.georef.corners import Box, plausible
from hcm_pipeline.georef.strip_crop import choose_segment, predicted

BUCHAREST = to_mercator(26.1, 44.43)


@pytest.mark.parametrize(
    ("size", "city"),
    [
        pytest.param((15437, 1152), (13900, 0, 15437, 1152), id="DS1026-2088DF095"),
        pytest.param((16330, 4829), (9400, 0, 13900, 1600), id="DZB00403100090H018002"),
    ],
)
@pytest.mark.parametrize("reversed_scan", [False, True])
def test_oriented_city_window(size: tuple[int, int], city: Box, reversed_scan: bool) -> None:
    width, height = size
    left, top, right, bottom = city
    cx, cy = BUCHAREST
    west, north = cx - (left + right) / 2, cy + (top + bottom) / 2
    film = [(west, north), (west + width, north), (west + width, north - height), (west, north - height)]
    corners = [(lat, lng) for lng, lat in (to_lnglat(x, y) for x, y in film)]
    window = MercatorBox(west + left, north - bottom, west + right, north - top)
    candidates = list(predicted(plausible(*size, corners), window, size))
    if reversed_scan:
        left, right = width - right, width - left
    pixels = numpy.zeros((height // 16 + 1, width // 16 + 1), numpy.uint8)
    patch = pixels[top // 16 : bottom // 16, left // 16 : right // 16]
    patch[:] = numpy.random.default_rng(7).integers(0, 256, patch.shape, dtype=numpy.uint8)

    chosen = choose_segment(pixels, size, candidates)

    assert chosen is not None
    x, y, u, v = chosen.box
    assert x <= left < right <= u
    assert y <= top < bottom <= v
    assert u - x <= (right - left) * 1.21
    assert v - y <= (bottom - top) * 1.21
    assert "USGS footprint" in chosen.reason


def test_missing_geometry_searches_for_texture_and_rejects_blank_film() -> None:
    pixels = numpy.zeros((80, 640), numpy.uint8)
    size = (6400, 800)
    assert choose_segment(pixels, size, []) is None
    pixels[:40, 560:] = numpy.random.default_rng(4).integers(0, 256, (40, 80), dtype=numpy.uint8)
    chosen = choose_segment(pixels, size, [])
    assert chosen is not None
    assert chosen.box == (5520, 0, 6400, 440)
    assert "missing footprint" in chosen.reason
