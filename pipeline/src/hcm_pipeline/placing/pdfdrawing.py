"""Where a PDF page draws its images, through its forms too (docs/research/M20-import-local.md §3, *PDFs*).

Some programs keep a page in pieces: a background and, over the holes cut in it, a label, a stamp or a figure, each an image in a form of
its own (the 1929 Teodorescu guide). The page's own drawing then names no image at all. So a form is walked as the page is: with its
`/Matrix`, its `/BBox` as the clip, its own list of names, and the opacity it is drawn with.

What a hostile file could make of it is bounded: a form never draws itself again, one that can reach no image is not read, and the forms
of one page are at most `FORMS_MOST`, `FORM_DEPTH` deep and `FORM_BYTES` of text, and draw `PIECES_MOST` images in all. A form that is
damaged is left out, the rest of the page still counts. A stencil inside a form is ink and is not taken, as before. Only a clip that is one
rectangle is followed; a page drawn through another one shows more of the image than a viewer would.
"""

from collections.abc import Callable, Iterator
from dataclasses import dataclass, replace
from typing import Final

import cv2
from pypdf import PageObject
from pypdf.errors import DeprecationError, PyPdfError
from pypdf.generic import ArrayObject, DictionaryObject, IndirectObject, StreamObject

from hcm_pipeline.placing.pdfcontent import Operand, operators
from hcm_pipeline.placing.pdfimage import PdfImage
from hcm_pipeline.placing.pdfshapes import IDENTITY, MATRIX_VALUES, Affine, Polygon, meet, quad, times
from hcm_pipeline.placing.pdfvalues import inside, name_in, numbers_of, value_in

# What reading a damaged or hostile file raises, in pypdf, PDFium, GDAL (RuntimeError) and OpenCV.
UNREADABLE: Final = (
    PyPdfError,
    DeprecationError,
    ArithmeticError,
    AttributeError,
    LookupError,
    OSError,
    RuntimeError,
    TypeError,
    ValueError,
    cv2.error,
)
FORMS_MOST: Final = 2_000
FORM_DEPTH: Final = 20
FORM_BYTES: Final = 100_000_000
PIECES_MOST: Final = 10_000
# The page a PDF without a page box means to most readers: US letter, in points.
LETTER: Final = (0.0, 0.0, 612.0, 792.0)
# A rectangle's four numbers, in `re` and in a `/BBox`.
BOX_VALUES: Final = 4
# The operators that start or go on with a path other than one rectangle, and those that end it.
PATH: Final = ("m", "l", "c", "v", "y")
PATH_ENDS: Final = ("n", "f", "F", "f*", "S", "s", "B", "B*", "b", "b*")


@dataclass(frozen=True)
class Placement:
    """An image drawn on the page: its matrix from the unit square to the page's user space, what of the page it may paint (None: all), how
    opaque it is drawn, and whether a form draws it."""

    image: PdfImage
    matrix: Affine
    clip: Polygon | None = None
    opacity: float = 1.0
    in_form: bool = False

    @property
    def quad(self) -> Polygon:
        return quad(self.matrix)

    @property
    def region(self) -> Polygon:
        """What of the page it paints."""
        return self.quad if self.clip is None else meet(self.quad, self.clip)


@dataclass(frozen=True)
class _State:
    """The graphics state as far as images need it. `group` is how opaque the forms around are drawn as a whole."""

    clip: Polygon
    ctm: Affine = IDENTITY
    opacity: float = 1.0
    group: float = 1.0


@dataclass(frozen=True)
class _Frame:
    """A page or a form being walked: its list of names, the state it starts in, and the forms around it, itself included."""

    resources: DictionaryObject
    start: _State
    around: tuple[int, ...] = ()


def _of_kind(names: DictionaryObject, kind: str) -> dict[str, StreamObject]:
    """The images or the forms in a list of names."""
    found = {name: value_in(names, name) for name in names}
    return {name: item for name, item in found.items() if isinstance(item, StreamObject) and name_in(item, "/Subtype") == kind}


def named_images(resources: DictionaryObject) -> Iterator[tuple[str, StreamObject]]:
    """The images that a page's or a form's names, and the forms among them, can draw. Each list of names is read once: forms often share
    the page's own, and a form may even name itself."""
    waiting: list[DictionaryObject] = [resources]
    read: dict[int, DictionaryObject] = {}
    while waiting:
        names = inside(waiting.pop(), "/XObject")
        if id(names) in read:
            continue
        read[id(names)] = names
        waiting.extend(inside(form, "/Resources") for form in _of_kind(names, "/Form").values())
        yield from _of_kind(names, "/Image").items()


def page_box(page: PageObject) -> tuple[float, float, float, float]:
    """The page's `/MediaBox`; a letter page when it has none."""
    given = value_in(page, "/MediaBox")
    left, bottom, right, top = numbers_of(given) if isinstance(given, ArrayObject) else LETTER
    return min(left, right), min(bottom, top), max(left, right), max(bottom, top)


def _box_quad(box: tuple[float, float, float, float], ctm: Affine) -> Polygon:
    """A box of two corners as the page sees it."""
    left, bottom, right, top = box
    return quad(times((right - left, 0.0, 0.0, top - bottom, left, bottom), ctm))


def _numbers(operands: list[Operand], count: int) -> list[float]:
    """The operands when they are `count` numbers, else none."""
    values = [value for value in operands if isinstance(value, float)]
    return values if len(values) == count else []


def _affine(values: list[float]) -> Affine:
    """A matrix of six numbers; the one that changes nothing for any other count."""
    if len(values) != MATRIX_VALUES:
        return IDENTITY
    a, b, c, d, e, f = values
    return a, b, c, d, e, f


def _layers_off(page: PageObject) -> frozenset[int]:
    """The numbers of the layers (`/OCG`) the file opens with switched off."""
    root = getattr(page.pdf, "root_object", None)
    shown = inside(inside(root, "/OCProperties"), "/D") if isinstance(root, DictionaryObject) else DictionaryObject()
    off = value_in(shown, "/OFF")
    return frozenset(item.idnum for item in off if isinstance(item, IndirectObject)) if isinstance(off, ArrayObject) else frozenset()


class _Budget:
    """What the forms and images of one page may still cost, and which lists of names reach an image."""

    def __init__(self) -> None:
        self.forms = FORMS_MOST
        self.bytes = FORM_BYTES
        self._reach: dict[int, tuple[DictionaryObject, bool]] = {}

    def allows(self, form: StreamObject, frame: _Frame) -> bool:
        """Not for a form inside itself, one too deep, or once the page's forms have cost what they may."""
        return id(form) not in frame.around and len(frame.around) < FORM_DEPTH and min(self.forms, self.bytes) > 0

    def reaches_image(self, resources: DictionaryObject) -> bool:
        names = inside(resources, "/XObject")
        if id(names) not in self._reach:
            self._reach[id(names)] = (names, next(named_images(resources), None) is not None)
        return self._reach[id(names)][1]

    def text(self, form: StreamObject) -> bytes:
        self.forms -= 1
        found = form.get_data()
        self.bytes -= len(found)
        return found


class _Walk:
    """The graphics state a page's or a form's drawing walks through, and the images drawn, which the forms in it add to."""

    def __init__(self, frame: _Frame, budget: _Budget, off: frozenset[int], found: list[Placement]) -> None:
        self.frame, self.budget, self.off, self.found = frame, budget, off, found
        self.state = frame.start
        self.saved: list[_State] = []
        self.path: Polygon = ()
        self.parts = 0
        self.clipping = False
        self.verbs: dict[str, Callable[[list[Operand]], None]] = {
            "q": self.save,
            "Q": self.restore,
            "cm": self.concat,
            "gs": self.look,
            "Do": self.draw,
            "re": self.rectangle,
            "W": self.clip,
            "W*": self.clip,
            **dict.fromkeys(PATH, self.line),
            **dict.fromkeys(PATH_ENDS, self.end_path),
        }

    def run(self, content: bytes) -> None:
        for verb, operands in operators(content):
            action = self.verbs.get(verb)
            if action is not None:
                action(operands)

    def save(self, _operands: list[Operand]) -> None:
        self.saved.append(self.state)

    def restore(self, _operands: list[Operand]) -> None:
        self.state = self.saved.pop() if self.saved else self.frame.start

    def concat(self, operands: list[Operand]) -> None:
        self.state = replace(self.state, ctm=times(_affine(_numbers(operands, MATRIX_VALUES)), self.state.ctm))

    def look(self, operands: list[Operand]) -> None:
        """A named state: of it, only how opaque what is filled is."""
        told = value_in(inside(inside(self.frame.resources, "/ExtGState"), str(operands[0])), "/ca") if operands else None
        if told is not None:
            self.state = replace(self.state, opacity=min(max(float(str(told)), 0.0), 1.0))

    def rectangle(self, operands: list[Operand]) -> None:
        self.parts += 1
        values = _numbers(operands, BOX_VALUES)
        if values:
            left, bottom, width, height = values
            self.path = _box_quad((left, bottom, left + width, bottom + height), self.state.ctm)

    def line(self, _operands: list[Operand]) -> None:
        self.parts += 1
        self.path = ()

    def clip(self, _operands: list[Operand]) -> None:
        self.clipping = True

    def end_path(self, _operands: list[Operand]) -> None:
        if self.clipping and self.parts == 1 and self.path:
            self.state = replace(self.state, clip=meet(self.state.clip, self.path))
        self.path, self.parts, self.clipping = (), 0, False

    def draw(self, operands: list[Operand]) -> None:
        item = value_in(inside(self.frame.resources, "/XObject"), str(operands[0])) if operands else None
        if not isinstance(item, StreamObject) or self._switched_off(item):
            return
        kinds = {"/Image": self._image, "/Form": self._form}
        action = kinds.get(name_in(item, "/Subtype"))
        if action is not None:
            action(item)

    def _switched_off(self, item: StreamObject) -> bool:
        layer = item.raw_get("/OC") if "/OC" in item else None
        return isinstance(layer, IndirectObject) and layer.idnum in self.off

    def _image(self, item: StreamObject) -> None:
        image, inner = PdfImage(item), bool(self.frame.around)
        if (inner and image.stencil) or len(self.found) >= PIECES_MOST:
            return
        self.found.append(Placement(image, self.state.ctm, self.state.clip, self.state.opacity * self.state.group, inner))

    def _form(self, form: StreamObject) -> None:
        """A form without names of its own uses those of what draws it."""
        own = value_in(form, "/Resources")
        resources = own if isinstance(own, DictionaryObject) else self.frame.resources
        if not self.budget.allows(form, self.frame) or not self.budget.reaches_image(resources):
            return
        try:
            frame = _Frame(resources, self._inside(form), (*self.frame.around, id(form)))
            _Walk(frame, self.budget, self.off, self.found).run(self.budget.text(form))
        except UNREADABLE:
            return

    def _inside(self, form: StreamObject) -> _State:
        """The state a form starts in. What a transparency group draws is put on the page as a whole with the opacity of now."""
        state = replace(self.state, ctm=times(_affine(numbers_of(value_in(form, "/Matrix"))), self.state.ctm))
        box = numbers_of(value_in(form, "/BBox"))
        if len(box) == BOX_VALUES:
            state = replace(state, clip=meet(state.clip, _box_quad((box[0], box[1], box[2], box[3]), state.ctm)))
        return replace(state, opacity=1.0, group=state.group * state.opacity) if "/Group" in form else state


def placements(page: PageObject) -> list[Placement]:
    """Every image the page draws, those in its forms too, in the order they are drawn."""
    found: list[Placement] = []
    content = page.get_contents()
    frame = _Frame(inside(page, "/Resources"), _State(_box_quad(page_box(page), IDENTITY)))
    _Walk(frame, _Budget(), _layers_off(page), found).run(content.get_data() if content is not None else b"")
    return found
