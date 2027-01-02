"""The plane geometry of a PDF page's drawing (docs/research/M20-import-local.md §3, *PDFs*): matrices, and the part of one convex shape
that lies in another (an image in its clip)."""

from itertools import pairwise
from typing import Final

Affine = tuple[float, float, float, float, float, float]
Point = tuple[float, float]
Polygon = tuple[Point, ...]

IDENTITY: Final[Affine] = (1.0, 0.0, 0.0, 1.0, 0.0, 0.0)
# A matrix's numbers, in `cm` and in a form's `/Matrix`.
MATRIX_VALUES: Final = 6
UNIT: Final[Polygon] = ((0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0))


def times(first: Affine, second: Affine) -> Affine:
    """`first` then `second`, as PDF's row-vector matrices (`cm` makes the new CTM `M x CTM`)."""
    a, b, c, d, e, f = first
    p, q, r, s, t, u = second
    return (a * p + b * r, a * q + b * s, c * p + d * r, c * q + d * s, e * p + f * r + t, e * q + f * s + u)


def quad(matrix: Affine) -> Polygon:
    """The unit square, where an image is drawn, through a matrix."""
    a, b, c, d, e, f = matrix
    return tuple((a * x + c * y + e, b * x + d * y + f) for x, y in UNIT)


def _signed(shape: Polygon) -> float:
    """Twice the shape's area, under zero when its corners go clockwise."""
    return sum(before[0] * at[1] - at[0] * before[1] for before, at in pairwise((*shape, *shape[:1])))


def area(shape: Polygon) -> float:
    return abs(_signed(shape)) / 2


def _cut(shape: Polygon, start: Point, end: Point) -> Polygon:
    """What of the shape lies on the left of the line from `start` to `end`."""
    along, up = end[0] - start[0], end[1] - start[1]
    sides = [along * (y - start[1]) - up * (x - start[0]) for x, y in shape]
    kept: list[Point] = []
    for (before, was), (at, now) in pairwise([(shape[-1], sides[-1]), *zip(shape, sides, strict=True)]):
        if was * now < 0:
            share = was / (was - now)
            kept.append((before[0] + share * (at[0] - before[0]), before[1] + share * (at[1] - before[1])))
        if now >= 0:
            kept.append(at)
    return tuple(kept)


def meet(shape: Polygon, window: Polygon) -> Polygon:
    """What two convex shapes share; nothing when the window is flat."""
    turn = _signed(window)
    if turn == 0:
        return ()
    corners = window if turn > 0 else window[::-1]
    for start, end in pairwise((*corners, *corners[:1])):
        if not shape:
            break
        shape = _cut(shape, start, end)
    return shape
