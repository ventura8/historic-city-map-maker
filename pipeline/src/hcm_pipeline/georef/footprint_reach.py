"""How much of the city a scene's footprint holds, said when nothing proved the frame (docs/research/M9-calibration.md §24).

Four Corona frames of Bucharest waited for points with no tile vote at all (2026-12-02): their footprints hold 24 to 30 % of the
city window and put the city's middle 0.7 km outside, 1.7 km inside, 9.5 and 13.8 km outside the strip's long edge; their stored
segments show fields and clouds, no city. No matcher finds a city the film does not hold, so the log says so in numbers.
"""

from collections.abc import Sequence
from typing import Final

import cv2
import numpy

from hcm_pipeline.geo import MercatorBox, ground_scale, to_mercator
from hcm_pipeline.georef.corners import LatLng

SAMPLES: Final = 40
PERCENT: Final = 100.0
KM: Final = 1000.0


def footprint_reach(footprint: Sequence[LatLng], window: MercatorBox) -> tuple[float, float]:
    """The share of `window` inside the footprint (0 to 1), and how far the window's middle lies inside its edge in ground metres
    (negative: outside)."""
    polygon = numpy.array([to_mercator(lng, lat) for lat, lng in footprint], numpy.float32)
    u, v = numpy.meshgrid(numpy.linspace(window.left, window.right, SAMPLES), numpy.linspace(window.bottom, window.top, SAMPLES))
    inside = [cv2.pointPolygonTest(polygon, (float(x), float(y)), False) >= 0 for x, y in zip(u.ravel(), v.ravel(), strict=True)]
    middle = ((window.left + window.right) / 2, (window.bottom + window.top) / 2)
    distance = cv2.pointPolygonTest(polygon, middle, True) * ground_scale(window.bounds().middle_lat)
    return float(numpy.mean(inside)), float(distance)


def footprint_note(footprint: Sequence[LatLng], window: MercatorBox) -> str:
    """The log's words for `footprint_reach`."""
    share, distance = footprint_reach(footprint, window)
    side = "inside" if distance >= 0 else "outside"
    return (
        f"the scene's footprint holds {share * PERCENT:.0f} % of the city window, and the city's middle lies {abs(distance) / KM:.1f} km"
        f" {side} the frame's edge"
    )
