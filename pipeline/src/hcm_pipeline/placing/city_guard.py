"""The city guard: a placement lands in the city or it is never offered as sure (docs/LESSONS.md, the 1974 archive maps).

The single-map search includes a margin around the city, so a dense street grid outside the city
(a suburb, a repeated block pattern) can win the coarse search. Its junctions then sit within a few pixels of OpenStreetMap's junctions
there, and a score made only of that closeness read "high, 98 %" for 100 pairs 18 km north-west of Bucharest. A placement lands in the
city when its centre lies inside the city's bounds grown by `CITY_CENTRE_MARGIN` and at least `CITY_INSIDE_MIN_SHARE` of the smaller of
the two boxes is shared (a district map lies mostly inside the city, a regional map holds most of it). The Python twin of `landsInCity`
in `packages/shared/src/schemas/autogcp.ts`, with the same constants.

The city's area (`CityArea`, lesson of 2026-12-06): a city's `bounds` are the map's view, and they can hold far more than the city
(Bucharest's reach from Buftea to Oltenița). Plans of Bucharest placed near Buftea and Otopeni, 15 km north, landed "in the city" by
those bounds alone. So every automatic placement also has its footprint's centre within `radius_m` of the city's `center` (the bounds'
middle when it has none): half the bounds' shorter side on the ground, at least `CITY_RADIUS_MIN_M` and at most `CITY_RADIUS_MAX_M`.
"""

import math
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import Final

from hcm_pipeline.documents import city_bounds
from hcm_pipeline.geo import MercatorBox, ground_scale, to_lnglat, to_mercator
from hcm_pipeline.jobs import JobContext

CITY_INSIDE_MIN_SHARE: Final = 0.5
CITY_CENTRE_MARGIN: Final = 0.25
CITY_RADIUS_MIN_M: Final = 3_000.0
CITY_RADIUS_MAX_M: Final = 12_000.0
FAR_FROM_CITY: Final = (
    "This map would land {km:.1f} km from the city's centre, outside the city, so it is not offered: open the version and place a few"
    " points in the georeferencer."
)


def _area(box: MercatorBox) -> float:
    return max(0.0, box.width) * max(0.0, box.height)


def _overlap(a: MercatorBox, b: MercatorBox) -> float:
    width = min(a.right, b.right) - max(a.left, b.left)
    height = min(a.top, b.top) - max(a.bottom, b.bottom)
    return width * height if width > 0 and height > 0 else 0.0


def lands_in_city(footprint: MercatorBox, city: MercatorBox) -> bool:
    """True when a map placed on `footprint` lands in the city of bounds `city` (not grown)."""
    grown = city.expanded(CITY_CENTRE_MARGIN)
    x, y = (footprint.left + footprint.right) / 2, (footprint.bottom + footprint.top) / 2
    if not (grown.left <= x <= grown.right and grown.bottom <= y <= grown.top):
        return False
    smaller = min(_area(footprint), _area(city))
    return smaller == 0 or _overlap(footprint, city) >= CITY_INSIDE_MIN_SHARE * smaller


def _city_box(ctx: JobContext) -> MercatorBox | None:
    record = ctx.read(f"cities/{ctx.city}")
    return city_bounds(record).mercator().expanded(CITY_CENTRE_MARGIN) if record and record.get("bounds") else None


def bounded_pairs[T](ctx: JobContext, candidates: Sequence[T], coordinates: Callable[[T], tuple[float, float]]) -> tuple[list[T], float]:
    """Keep targets inside the city margin. A minority of survivors scales confidence by its share of the original batch."""
    box = _city_box(ctx)
    kept = [pair for pair in candidates if _inside(box, coordinates(pair))]
    dropped = len(candidates) - len(kept)
    if dropped:
        ctx.log.warn(f"job {ctx.job.id}: dropped {dropped} of {len(candidates)} matcher pairs outside the verified city window", ctx.step)
    return kept, len(kept) / len(candidates) if dropped > len(kept) else 1.0


def _inside(box: MercatorBox | None, point: tuple[float, float]) -> bool:
    x, y = point
    return box is not None and box.left <= x <= box.right and box.bottom <= y <= box.top


@dataclass(frozen=True)
class CityArea:
    """Where a map of the city may lie: its centre (Mercator metres) and a radius on the ground."""

    centre: tuple[float, float]
    radius_m: float

    def distance_m(self, point: tuple[float, float]) -> float:
        """How far `point` (Mercator metres) lies from the centre, on the ground."""
        (x, y), (cx, cy) = point, self.centre
        return math.hypot(x - cx, y - cy) * ground_scale(to_lnglat(cx, cy)[1])

    def holds(self, point: tuple[float, float]) -> bool:
        return self.distance_m(point) <= self.radius_m

    def note(self, footprint: MercatorBox) -> str | None:
        """Why a map placed on `footprint` is not offered (its centre outside the area), in one line; None when it lies inside."""
        centre = ((footprint.left + footprint.right) / 2, (footprint.bottom + footprint.top) / 2)
        return None if self.holds(centre) else FAR_FROM_CITY.format(km=self.distance_m(centre) / 1000)


def _centre_of(record: Mapping[str, object], box: MercatorBox) -> tuple[float, float]:
    centre = record.get("center")
    if isinstance(centre, Mapping) and isinstance(centre.get("lng"), float | int) and isinstance(centre.get("lat"), float | int):
        return to_mercator(float(centre["lng"]), float(centre["lat"]))
    return (box.left + box.right) / 2, (box.bottom + box.top) / 2


def city_area(record: Mapping[str, object]) -> CityArea | None:
    """The city's area from its document (`center`, `bounds`); None without bounds."""
    if not record.get("bounds"):
        return None
    box = city_bounds(record).mercator()
    centre = _centre_of(record, box)
    half_m = min(box.width, box.height) / 2 * ground_scale(to_lnglat(*centre)[1])
    return CityArea(centre, min(CITY_RADIUS_MAX_M, max(CITY_RADIUS_MIN_M, half_m)))


def area_of(ctx: JobContext) -> CityArea | None:
    """The job's city's area, or None when the city has no bounds."""
    record = ctx.read(f"cities/{ctx.city}")
    return None if record is None else city_area(record)


def area_note(ctx: JobContext, footprint: MercatorBox) -> str | None:
    """Why an automatic placement on `footprint` is not offered (outside the city's area), logged; None when it may be."""
    area = area_of(ctx)
    if area is None:
        return None
    note = area.note(footprint)
    if note is not None:
        ctx.log.warn(f"off-place: the footprint's centre lies outside the city's {area.radius_m / 1000:.0f} km area: {note}", ctx.step)
    return note
