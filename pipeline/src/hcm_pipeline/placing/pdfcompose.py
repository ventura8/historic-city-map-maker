"""A PDF page drawn from its images as it is shown (docs/research/M20-import-local.md §3, *PDFs*; finding of 2026-11-22, LESSONS 759).

The page's largest image as stored is not always the page: a scan stored upright on a turned page (`/Rotate`), placed stretched, or cut
into strips or pieces. Taken out as stored, the plan-ghid 1923 reduced to one page came out 1029 x 1934 px against a landscape page:
squeezed and coarse; the 1929 Teodorescu guide, whose pages are pieces in forms, came out with white holes. Here the images the page draws
(`pdfdrawing.py`) are placed by their matrices on a canvas of the page's box at the finest image's own density, then turned by `/Rotate`:
full resolution, the true aspect. A page whose one image already is the page (upright, no turn, its pixels' aspect the placement's) is still
taken out byte for byte (`pdfpages.py`), also when a form adds something nobody sees or a tiny mark. The canvas is held to `CANVAS_MAX_PX`.
"""

import math
from typing import Any, Final

import cv2
import numpy
from numpy.typing import NDArray
from pypdf import PageObject

from hcm_pipeline.placing.pdfdrawing import UNREADABLE, Placement, page_box
from hcm_pipeline.placing.pdfium import UInt8Array
from hcm_pipeline.placing.pdfpixels import RGB, ROWS, TOP, Pixels
from hcm_pipeline.placing.pdfshapes import Affine, Polygon, area
from hcm_pipeline.placing.pdfvalues import number_in

# The canvas's pixels at most (a 16,000 x 12,500 page): finer images are drawn at the density that fits.
CANVAS_MAX_PX: Final = 200_000_000
# How far a placement's aspect may differ from its pixels' before the page is drawn rather than taken out as stored.
ASPECT_TOLERANCE: Final = 0.01
# An image in a form that covers less of the page than this is a mark: on its own no reason to draw the page (the 1929 guide's smallest
# piece covers 0.17 %). One that covers less than the second is drawn, but the page is not made as fine as it is.
MARK_SHARE: Final = 0.001
SHARP_SHARE: Final = 0.02
# How much of a shape counts as all of it.
WHOLE: Final = 0.999
# A polygon's corners are given to OpenCV in sixteenths of a pixel.
SIXTEENTHS: Final = 4

Matrix = NDArray[Any]


def _rotation(page: PageObject) -> int:
    return number_in(page, "/Rotate") % 360


def _page_area(page: PageObject) -> float:
    left, bottom, right, top = page_box(page)
    return (right - left) * (top - bottom)


def _share(placement: Placement, whole: float) -> float:
    """How much of the page an image covers; all of it when the page itself draws it: only what forms draw is weighed."""
    if not placement.in_form:
        return 1.0
    return area(placement.region) / whole if whole > 0 and placement.opacity > 0 else 0.0


def _hides_all(placement: Placement, whole: float) -> bool:
    """Opaque over the whole page: nothing drawn before it is seen."""
    opaque = placement.opacity >= 1 and not placement.image.has_mask and not placement.image.stencil
    return opaque and area(placement.region) >= WHOLE * whole


def _uncovered(drawn: list[Placement], whole: float) -> int:
    """Where in the order of drawing the last image that hides the whole page stands; the first without one."""
    return max((at for at, placement in enumerate(drawn) if _hides_all(placement, whole)), default=0)


def shown(page: PageObject, drawn: list[Placement]) -> list[Placement]:
    """The images drawn, without those of forms that nobody sees: off the page, clipped away, clear, or under a later one that hides the
    whole page."""
    whole = _page_area(page)
    last = _uncovered(drawn, whole)
    # Of what lies under it a form's images show nothing; the page's own are kept, as ever.
    return [placement for at, placement in enumerate(drawn) if _share(placement, whole if at >= last else 0.0) > 0]


def main_images(page: PageObject, drawn: list[Placement]) -> list[Placement]:
    """The images drawn, tiny marks in forms aside."""
    whole = _page_area(page)
    return [placement for placement in drawn if _share(placement, whole) >= MARK_SHARE]


def is_as_stored(page: PageObject, drawn: list[Placement]) -> bool:
    """The page is its one image upright, tiny marks in forms aside: taken out as stored. A page that draws none is too (its largest image
    is all there is)."""
    main = main_images(page, drawn)
    if not main:
        return True
    return len(main) == 1 and _rotation(page) == 0 and _upright(main[0])


def _upright(placement: Placement) -> bool:
    """Drawn unturned, unmirrored, with its pixels' aspect."""
    a, b, c, d, _e, _f = placement.matrix
    if b != 0 or c != 0 or a <= 0 or d <= 0:
        return False
    return math.isclose(a / d, placement.image.width / placement.image.height, rel_tol=ASPECT_TOLERANCE)


def _density(drawn: list[Placement]) -> float:
    """Pixels a point of the finest image drawn, or of its mask (its long side over the length it is drawn at)."""
    best = 0.0
    for placement in drawn:
        a, b, c, d, _e, _f = placement.matrix
        across, down = math.hypot(a, b), math.hypot(c, d)
        if across > 0 and down > 0:
            width, height = placement.image.finest
            best = max(best, width / across, height / down)
    return best


def _pixels(placement: Placement) -> tuple[UInt8Array, UInt8Array | None] | None:
    """The image's pixels and how opaque each is; the pixels alone when only the mask is damaged; None when the image cannot be decoded:
    the others are still drawn."""
    try:
        return placement.image.drawn()
    except UNREADABLE:
        pass
    try:
        return placement.image.rgb(), None
    except UNREADABLE:
        return None


class _Canvas:
    """The page's pixels while its images are put on it, white at first."""

    def __init__(self, box: tuple[float, float, float, float], scale: float) -> None:
        self.left, bottom, right, self.top = box
        self.scale = scale
        self.values = numpy.full((round((self.top - bottom) * scale), round((right - self.left) * scale), 3), TOP, numpy.uint8)

    def onto(self, matrix: Affine, size: tuple[int, int]) -> Matrix:
        """From the pixels of a picture of `size` to the canvas's: pixel (u, v) is the unit square's (u / W, 1 - v / H), then the CTM, then
        the canvas's flipped y."""
        a, b, c, d, e, f = matrix
        width, height = size
        scale = self.scale
        return numpy.array(
            [
                [scale * a / width, -scale * c / height, scale * (c + e - self.left)],
                [-scale * b / width, scale * d / height, scale * (self.top - d - f)],
            ]
        )

    def corners(self, shape: Polygon) -> Matrix:
        """A shape of the page in the canvas's pixels, counted from the middle of the first."""
        points: Matrix = numpy.array([((x - self.left) * self.scale, (self.top - y) * self.scale) for x, y in shape]) - 0.5
        return points

    def window(self, placement: Placement) -> tuple[slice, slice] | None:
        """The rows and columns an image touches: nothing else is worked on. None when it lies off the page."""
        corners = self.corners(placement.quad)
        high, wide = self.values.shape[:2]
        first = numpy.clip(numpy.floor(corners.min(axis=0)) - 1, 0, (wide, high)).astype(int)
        last = numpy.clip(numpy.ceil(corners.max(axis=0)) + 2, 0, (wide, high)).astype(int)
        return None if (first >= last).any() else (slice(first[1], last[1]), slice(first[0], last[0]))

    def put(self, placement: Placement) -> None:
        """One image, warped onto the part of the canvas it touches."""
        window = self.window(placement)
        found = None if window is None else _pixels(placement)
        if window is None or found is None:
            return
        _lay(self.values[window], _Warp(self, placement, window), *found)


class _Warp:
    """One image's pictures (its colours, its mask) drawn onto its window of the canvas.

    A piece that a form draws meets its neighbours without a gap or a dark line: its pixels are counted from their middles, and go on past
    its edge. The images a page draws itself keep the older way, up to half a pixel of theirs off: their pages come out as they always did.
    """

    def __init__(self, canvas: _Canvas, placement: Placement, window: tuple[slice, slice]) -> None:
        rows, columns = window
        self.canvas, self.placement = canvas, placement
        self.start = numpy.array([columns.start, rows.start], float)
        self.size = (columns.stop - columns.start, rows.stop - rows.start)

    def _drawn(self, pixels: UInt8Array, flags: int, border: int) -> UInt8Array:
        onto = self.canvas.onto(self.placement.matrix, (pixels.shape[1], pixels.shape[0]))
        if self.placement.in_form:
            onto[:, 2] += onto[:, :2].sum(axis=1) / 2 - 0.5
        onto[:, 2] -= self.start
        return numpy.asarray(cv2.warpAffine(pixels, onto, self.size, flags=flags, borderMode=border), numpy.uint8)

    def smooth(self, pixels: UInt8Array) -> UInt8Array:
        return self._drawn(pixels, cv2.INTER_LINEAR, cv2.BORDER_REPLICATE if self.placement.in_form else cv2.BORDER_CONSTANT)

    def cover(self, size: tuple[int, int]) -> UInt8Array:
        """Where an image of `size` is, inside its clip: 255, else 0."""
        cover = self._drawn(numpy.full(size[::-1], TOP, numpy.uint8), cv2.INTER_NEAREST, cv2.BORDER_CONSTANT)
        region = self.placement.region
        if area(region) >= WHOLE * area(self.placement.quad):
            return cover
        inside = numpy.zeros_like(cover)
        if region:
            corners = (self.canvas.corners(region) - self.start) * (1 << SIXTEENTHS)
            cv2.fillConvexPoly(inside, numpy.rint(corners).astype(numpy.int32), TOP, shift=SIXTEENTHS)
        return numpy.asarray(numpy.minimum(cover, inside), numpy.uint8)


def _lay(under: UInt8Array, warp: _Warp, pixels: UInt8Array, alpha: UInt8Array | None) -> None:
    """An image's pixels put on the part of the canvas under it, as opaque as its mask `alpha` and the page's drawing say."""
    cover = warp.cover((pixels.shape[1], pixels.shape[0]))
    warped = warp.smooth(pixels)
    if alpha is None and warp.placement.opacity >= 1:
        under[cover > 0] = warped[cover > 0]
        return
    if alpha is not None:
        cover = numpy.minimum(cover, warp.smooth(alpha))
    _blend(under, warped, cover, warp.placement.opacity)


def _blend(under: UInt8Array, over: UInt8Array, cover: UInt8Array, opacity: float) -> None:
    """`over` laid on `under`, each pixel as opaque as `cover` says times `opacity`, a few rows at a time."""
    for start in range(0, len(under), ROWS):
        rows = slice(start, start + ROWS)
        share = cover[rows][:, :, None].astype(numpy.float32) * (opacity / TOP)
        under[rows] = numpy.rint(under[rows] * (1 - share) + over[rows] * share).astype(numpy.uint8)


def _scale(page: PageObject, drawn: list[Placement]) -> float:
    """The canvas's pixels a point: the finest image's that is no small one, or what `CANVAS_MAX_PX` leaves; 0 when nothing can be drawn."""
    whole = _page_area(page)
    if whole <= 0:
        return 0.0
    large = [placement for placement in drawn if _share(placement, whole) >= SHARP_SHARE]
    return min(_finest(large or drawn, whole), math.sqrt(CANVAS_MAX_PX / whole))


def _finest(drawn: list[Placement], whole: float) -> float:
    """The finest image's density; the largest piece's own when that is as good as the same: its pixels then stay where they are."""
    finest = _density(drawn)
    largest = max(drawn, key=lambda placement: _share(placement, whole))
    own = _density([largest])
    return own if largest.in_form and own >= finest * (1 - ASPECT_TOLERANCE) else finest


def compose(page: PageObject, drawn: list[Placement]) -> Pixels | None:
    """The page drawn from its images at the finest one's density, turned by `/Rotate`; None when nothing can be drawn."""
    scale = _scale(page, drawn)
    if scale <= 0:
        return None
    canvas = _Canvas(page_box(page), scale)
    for placement in drawn:
        canvas.put(placement)
    return Pixels(RGB, numpy.ascontiguousarray(numpy.rot90(canvas.values, k=-_rotation(page) // 90)))
