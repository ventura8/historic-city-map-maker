"""The city guard: a placement lands in the city or it is never offered as sure (docs/LESSONS.md, the 1974 archive maps).

The single-map search includes a margin around the city, so a dense street grid outside the city
(a suburb, a repeated block pattern) can win the coarse search. Its junctions then sit within a few pixels of OpenStreetMap's junctions
there, and a score made only of that closeness read "high, 98 %" for 100 pairs 18 km north-west of Bucharest. A placement lands in the
city when its centre lies inside the city's bounds grown by `CITY_CENTRE_MARGIN` and at least `CITY_INSIDE_MIN_SHARE` of the smaller of
the two boxes is shared (a district map lies mostly inside the city, a regional map holds most of it). The Python twin of `landsInCity`
in `packages/shared/src/schemas/autogcp.ts`, with the same constants.
"""

from collections.abc import Callable, Sequence
from typing import Final

from hcm_pipeline.documents import city_bounds
from hcm_pipeline.geo import MercatorBox
from hcm_pipeline.jobs import JobContext

CITY_INSIDE_MIN_SHARE: Final = 0.5
CITY_CENTRE_MARGIN: Final = 0.25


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
