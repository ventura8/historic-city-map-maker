"""Which end of a panoramic strip the film starts at, from the camera letter and the footprint (docs/research/M9-calibration.md §19).

A Corona or KH-9 panoramic frame's id ends in its camera's letter (`DS1026-2088DF095`: F, the forward camera; `...DA043`: A, the aft one).
On every proved frame of Bucharest (36 KH-9 pan, KH-4A DA043, KH-4B DF026) and on DF095 read by eye, the film's first column lies at the
end of the footprint that holds the footprint's first vertex for a forward camera, and at the other end for an aft one; no frame was
mirrored. Before, a strip whose city lies at one end was searched at both ends in the order of the columns, and with nothing proved the
busier-looking end was cut: DF095's crop was the Danube 250 km from the city.
"""

import math
from collections.abc import Sequence
from typing import Final

import numpy

from hcm_pipeline.calibrate.prior import ENTITY
from hcm_pipeline.geo import to_mercator
from hcm_pipeline.georef.corners import Assignment, LatLng

# The cameras the rule was measured on.
SENSORS: Final = frozenset({"KH-4", "KH-4A", "KH-4B", "KH-9-pan"})
# The camera letter, and whether the film's first column lies at the footprint's first vertex's end.
STARTS_AT_FIRST: Final = {"F": True, "A": False}


def starts_at_first(sensor: str, entity_id: str) -> bool | None:
    """True: the film starts at the footprint's first vertex's end; False: at the other; None: nothing is known for this frame."""
    found = ENTITY.match(entity_id)
    if sensor not in SENSORS or found is None:
        return None
    return STARTS_AT_FIRST.get(found["camera"])


def col0_at_first(each: Assignment, size: tuple[int, int], first: LatLng) -> bool:
    """Whether `each` puts the film's first column nearer the footprint's first vertex than its last column."""
    width, height = size
    x, y = each.to_mercator(numpy.array([0.0, float(width)]), numpy.array([height / 2, height / 2]))
    vx, vy = to_mercator(first[1], first[0])
    return math.hypot(float(x[0]) - vx, float(y[0]) - vy) <= math.hypot(float(x[1]) - vx, float(y[1]) - vy)


def _named(
    orientations: Sequence[Assignment], size: tuple[int, int], footprint: Sequence[LatLng], rule: bool | None
) -> list[Assignment] | None:
    """The orientations the camera letter names; None when it names none (no rule, or no footprint)."""
    if rule is None or not footprint:
        return None
    return [each for each in orientations if col0_at_first(each, size, footprint[0]) is rule]


def expected_first(
    orientations: Sequence[Assignment], size: tuple[int, int], footprint: Sequence[LatLng], rule: bool | None
) -> list[Assignment]:
    """The orientations the camera letter expects first, the rest after (each group as given); all as given with no rule."""
    named = _named(orientations, size, footprint, rule) or []
    return named + [each for each in orientations if each not in named]


def expected_only(
    orientations: Sequence[Assignment], size: tuple[int, int], footprint: Sequence[LatLng], rule: bool | None
) -> list[Assignment]:
    """Only the orientations the camera letter expects (all of them with no rule, or when none is expected)."""
    return _named(orientations, size, footprint, rule) or list(orientations)
