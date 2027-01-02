"""A PDF page whose images are pieces that forms draw: composed whole, or still taken out as stored when it is really one scan
(docs/research/M20-import-local.md §3, *PDFs*; the 1929 Teodorescu guide, whose pages came out with white holes)."""

import zlib
from pathlib import Path

import numpy
import pytest
from hcm_pipeline.placing import pdfdrawing
from hcm_pipeline.placing.pdfpages import extract_pages
from pypdf.generic import StreamObject

from tests.unit.pdf_support import Page, Value, grey_jpeg, image, raw_page, raw_pdf, raw_stream, read, stream, write_pdf

PAGE = (100.0, 200.0)
# The page's scan, two pixels a point, and what draws it over the page.
WHOLE = b"q 100 0 0 200 0 0 cm /Scan Do Q "
FULL_BOX: list[Value] = [0, 0, 100, 200]


def flat(shade: int, size: tuple[int, int], facts: dict[str, Value] | None = None) -> StreamObject:
    """A grey image of one shade, stored without loss."""
    data = zlib.compress(bytes([shade]) * (size[0] * size[1]))
    return image(data, size, {"/ColorSpace": "/DeviceGray", "/Filter": "/FlateDecode", **(facts or {})})


def form(
    content: bytes, images: dict[str, StreamObject], facts: dict[str, Value] | None = None, opacities: dict[str, float] | None = None
) -> StreamObject:
    """A form with its images and its named states of how opaque it draws."""
    names: dict[str, Value] = {f"/{name}": item for name, item in images.items()}
    states: dict[str, Value] = {f"/{name}": {"/ca": value} for name, value in (opacities or {}).items()}
    return stream(content, {"/Subtype": "/Form", "/Resources": {"/XObject": names, "/ExtGState": states}, **(facts or {})})


def scan(shade: int = 200) -> StreamObject:
    return grey_jpeg(numpy.full((400, 200), shade, numpy.uint8))


def background() -> StreamObject:
    """The whole page in a form of its own."""
    return form(b"q 100 0 0 200 0 0 cm /Im0 Do Q", {"Im0": flat(200, (200, 400))}, {"/BBox": FULL_BOX})


def page_file(tmp_path: Path, images: dict[str, StreamObject], content: bytes, extra: dict[str, Value] | None = None) -> Path:
    pages = extract_pages(write_pdf(tmp_path / "plan.pdf", [Page(images, content, PAGE, extra or {})]), tmp_path / "pages")
    assert pages is not None
    assert pages.without_image == 0
    return pages.files[0]


def near(shown: numpy.ndarray, shade: int) -> bool:
    return bool((numpy.abs(shown.astype(int) - shade) <= 1).all())


def test_happy_path_a_page_of_pieces_in_forms_comes_out_whole(tmp_path: Path) -> None:
    """Scenarios: S-P20-HAPPY-PDF-PIECES"""
    # The form's own matrix halves it and moves it up; the page moves it right. A form inside it draws one more piece over its corner.
    corner = form(b"q 20 0 0 20 0 0 cm /Im0 Do Q", {"Im0": flat(120, (20, 20))})
    label = form(
        b"q 80 0 0 40 0 0 cm /Im0 Do Q /Corner Do",
        {"Im0": flat(40, (80, 40)), "Corner": corner},
        {"/Matrix": [0.5, 0, 0, 0.5, 0, 100], "/BBox": [0, 0, 80, 40]},
    )

    shown = page_file(tmp_path, {"Fg": background(), "P0": label}, b"q /Fg Do Q 1 0 0 1 20 0 cm q /P0 Do Q")

    pixels = read(shown)
    expected = numpy.full((400, 200), 200)
    expected[160:200, 40:120] = 40
    expected[180:200, 40:60] = 120
    assert shown.suffix == ".tif"
    assert pixels.shape == expected.shape
    assert (numpy.abs(pixels.astype(int) - expected) <= 1).all()


def test_happy_path_the_page_is_as_fine_as_its_sharpest_piece_but_not_as_a_small_mark(tmp_path: Path) -> None:
    """Scenarios: S-P20-HAPPY-PDF-PIECES"""
    fine = form(b"50 0 0 40 0 0 cm /Im0 Do", {"Im0": flat(40, (200, 160))})
    mark = form(b"10 0 0 10 80 180 cm /Im0 Do", {"Im0": flat(0, (300, 300))})

    pixels = read(page_file(tmp_path, {"Fg": background(), "P0": fine, "P1": mark}, b"/Fg Do /P0 Do /P1 Do"))

    assert pixels.shape == (800, 400)
    assert near(pixels[640:, :200], 40)
    assert near(pixels[40:80, 320:360], 0)
    assert near(pixels[:640, :320], 200)


@pytest.mark.parametrize("kind", ["/SMask", "/Mask"])
def test_happy_path_a_piece_shows_only_what_its_mask_leaves(tmp_path: Path, kind: str) -> None:
    """Scenarios: S-P20-HAPPY-PDF-PIECES"""
    # The mask is twice as fine as the piece, and as the background: the left half of the piece is clear.
    half = numpy.zeros((80, 80), numpy.uint8)
    half[:, 40:] = 255
    masks = {
        "/SMask": image(half.tobytes(), (80, 80), {"/ColorSpace": "/DeviceGray"}),
        "/Mask": image(numpy.packbits(half == 0, axis=1).tobytes(), (80, 80), {"/ImageMask": True}),
    }
    piece = form(b"20 0 0 20 0 0 cm /Im0 Do", {"Im0": flat(40, (40, 40), {kind: masks[kind]})})

    pixels = read(page_file(tmp_path, {"Fg": background(), "P0": piece}, b"/Fg Do /P0 Do"))

    assert pixels.shape == (800, 400)
    assert near(pixels[720:, :39], 200)
    assert near(pixels[720:, 41:80], 40)


def test_happy_path_a_piece_is_cut_by_its_box_and_by_a_rectangle(tmp_path: Path) -> None:
    """Scenarios: S-P20-HAPPY-PDF-PIECES"""
    dark = {"Im0": flat(40, (200, 400))}
    boxed = form(b"100 0 0 200 0 0 cm /Im0 Do", dark, {"/BBox": [0, 0, 100, 50]})
    cut = form(b"q 0 100 50 50 re W n 100 0 0 200 0 0 cm /Im0 Do Q", dark)
    # A clip along other lines is not followed: the piece is drawn whole, here where the box lets it.
    other = form(b"0 0 m 1 1 l 9 0 l W n 100 0 0 200 0 0 cm /Im0 Do", dark, {"/BBox": [90, 190, 100, 200]})
    drawing = b"/Fg Do /Boxed Do /Cut Do /Other Do"

    pixels = read(page_file(tmp_path, {"Fg": background(), "Boxed": boxed, "Cut": cut, "Other": other}, drawing))

    assert near(pixels[301:], 40)
    assert near(pixels[101:199, :99], 40)
    assert near(pixels[:19, 181:], 40)
    assert near(pixels[201:299], 200)
    assert near(pixels[21:99], 200)


def test_happy_path_a_see_through_piece_is_mixed_with_what_lies_under_it(tmp_path: Path) -> None:
    """Scenarios: S-P20-HAPPY-PDF-PIECES"""
    group: dict[str, Value] = {"/Group": {"/S": "/Transparency"}}
    veil = form(b"/Full gs 100 0 0 100 0 0 cm /Im0 Do", {"Im0": flat(0, (200, 200))}, group, {"Full": 1.0})
    page_state = form(b"/Half gs /Veil Do /Missing gs", {"Veil": veil}, None, {"Half": 0.5})

    pixels = read(page_file(tmp_path, {"Fg": background(), "P0": page_state}, b"/Fg Do /P0 Do"))

    assert near(pixels[:200], 200)
    assert near(pixels[200:], 100)


UNSEEN = {
    "nothing": (b"", {}),
    "off-the-page": (b"50 0 0 50 300 0 cm /Im0 Do", {}),
    "flat": (b"50 0 0 0 0 0 cm /Im0 Do", {}),
    "clipped-away": (b"50 0 0 50 0 0 cm /Im0 Do", {"/BBox": [0, 60, 100, 200]}),
    "flat-box": (b"50 0 0 50 0 0 cm /Im0 Do", {"/BBox": [0, 0, 0, 0]}),
    "tiny": (b"3 0 0 3 5 5 cm /Im0 Do", {}),
}


@pytest.mark.parametrize(("content", "facts"), UNSEEN.values(), ids=UNSEEN)
def test_happy_path_one_scan_with_something_unseen_or_tiny_in_a_form_is_taken_as_stored(
    tmp_path: Path, content: bytes, facts: dict[str, Value]
) -> None:
    """Scenarios: S-P20-HAPPY-PDF-PIECES-ONE-SCAN"""
    extra = form(content, {"Im0": flat(40, (900, 900))}, facts)

    shown = page_file(tmp_path, {"Scan": scan(), "Extra": extra}, WHOLE + b"/Extra Do")

    assert shown.suffix == ".jpg"
    assert shown.read_bytes() == scan().get_data()


def test_happy_path_a_clear_piece_a_hidden_one_and_a_stencil_leave_the_scan_as_stored(tmp_path: Path) -> None:
    """Scenarios: S-P20-HAPPY-PDF-PIECES-ONE-SCAN"""
    clear = form(b"/None gs 100 0 0 200 0 0 cm /Im0 Do", {"Im0": flat(40, (900, 900))}, None, {"None": 0.0})
    ink = form(b"100 0 0 200 0 0 cm /Im0 Do", {"Im0": image(bytes(5000), (200, 200), {"/ImageMask": True})})
    whole = form(b"100 0 0 200 0 0 cm /Im0 Do", {"Im0": scan()})

    shown = page_file(tmp_path, {"Under": background(), "Fg": whole, "Clear": clear, "Ink": ink}, b"/Under Do /Fg Do /Clear Do /Ink Do")

    assert shown.suffix == ".jpg"
    assert shown.read_bytes() == scan().get_data()


def test_happy_path_a_scan_that_a_form_turns_is_drawn_turned(tmp_path: Path) -> None:
    """Scenarios: S-P20-HAPPY-PDF-PIECES"""
    sides = numpy.full((100, 200), 220, numpy.uint8)
    sides[:, :100] = 30
    turned = form(b"200 0 0 100 0 0 cm /Im0 Do", {"Im0": grey_jpeg(sides)}, {"/Matrix": [0, 1, -1, 0, 100, 0]})

    pixels = read(page_file(tmp_path, {"Fg": turned}, b"/Fg Do"))

    assert pixels.shape == (200, 100)
    assert near(pixels[:90], 220)
    assert near(pixels[110:], 30)


def test_happy_path_a_layer_switched_off_is_not_drawn(tmp_path: Path) -> None:
    """Scenarios: S-P20-HAPPY-PDF-PIECES-ONE-SCAN"""
    dark = raw_stream(b"/Type/XObject/Subtype/Image/Width 2/Height 2/BitsPerComponent 8/ColorSpace/DeviceGray", bytes(4))
    over = raw_stream(b"/Type/XObject/Subtype/Form/BBox[0 0 37 53]/OC 7 0 R/Resources<</XObject<</D 8 0 R>>>>", b"37 0 0 53 0 0 cm /D Do")
    light = raw_stream(b"/Type/XObject/Subtype/Image/Width 37/Height 53/BitsPerComponent 8/ColorSpace/DeviceGray", b"\xc8" * 37 * 53)
    objects = raw_page(light, [over, b"<</Type/OCG/Name(Notes)>>", dark])
    objects[2] = objects[2].replace(b"/I 5 0 R", b"/I 5 0 R/F 6 0 R")
    objects[3] = raw_stream(b"", b"q 37 0 0 53 0 0 cm /I Do Q /F Do")
    shades = []
    for name, catalog in (("on", b"[]"), ("off", b"[7 0 R]")):
        objects[0] = b"<</Type/Catalog/Pages 2 0 R/OCProperties<</OCGs[7 0 R]/D<</OFF%b>>>>>>" % catalog
        pages = extract_pages(raw_pdf(tmp_path / f"{name}.pdf", objects), tmp_path / name)
        assert pages is not None
        shades.append(int(read(pages.files[0])[20, 20]))

    assert shades == [0, 200]


def test_happy_path_pages_that_share_one_list_each_give_the_scan_they_draw(tmp_path: Path) -> None:
    """Scenarios: S-P20-HAPPY-PDF-SHARED"""
    small, large = scan(90), grey_jpeg(numpy.full((600, 300), 30, numpy.uint8))
    images = {"Small": small, "Large": large}
    drawings = [f"q 100 0 0 200 0 0 cm /{name} Do Q".encode() for name in images]

    pages = extract_pages(write_pdf(tmp_path / "shared.pdf", [Page(images, drawing, PAGE) for drawing in drawings]), tmp_path / "pages")

    assert pages is not None
    assert [path.read_bytes() for path in pages.files] == [small.get_data(), large.get_data()]


def test_bad_path_a_piece_that_cannot_be_read_leaves_the_rest_of_the_page(tmp_path: Path) -> None:
    """Scenarios: S-P20-BAD-PDF-PIECES"""
    broken = form(b"50 0 0 50 0 0 cm /Im0 Do", {"Im0": flat(40, (100, 100), {"/Filter": "/NoSuchDecode"})})
    bad_mask = flat(0, (9, 9), {"/Filter": "/NoSuchDecode"})
    unmasked = form(b"50 0 0 50 50 0 cm /Im0 Do", {"Im0": flat(40, (100, 100), {"/SMask": bad_mask})})
    unread = form(b"50 0 0 50 0 100 cm /Im0 Do", {"Im0": flat(40, (100, 100))}, {"/Filter": "/NoSuchDecode"})
    drawing = b"/Fg Do /P0 Do /P1 Do /P2 Do"

    pixels = read(page_file(tmp_path, {"Fg": background(), "P0": broken, "P1": unmasked, "P2": unread}, drawing))

    assert near(pixels[:300], 200)
    assert near(pixels[300:, :100], 200)
    assert near(pixels[300:, 100:], 40)


def test_bad_path_forms_that_draw_each_other_end_and_cost_no_more_than_allowed(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Scenarios: S-P20-BAD-PDF-PIECES"""
    # Twenty forms, each of which draws the scan and all twenty again.
    forms = range(20)
    names = b"<</XObject<</I 5 0 R%b>>>>" % b"".join(b"/F%d %d 0 R" % (number, 7 + number) for number in forms)
    drawing = b"q 37 0 0 53 0 0 cm /I Do Q " + b"".join(b"/F%d Do " % number for number in forms)
    light = raw_stream(b"/Type/XObject/Subtype/Image/Width 37/Height 53/BitsPerComponent 8/ColorSpace/DeviceGray", b"\xc8" * 37 * 53)
    objects = raw_page(light, [names, *[raw_stream(b"/Type/XObject/Subtype/Form/Resources 6 0 R", drawing) for _ in forms]])
    objects[2] = b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 37 53]/Contents 4 0 R/Resources 6 0 R>>"
    objects[3] = raw_stream(b"", drawing)
    source = raw_pdf(tmp_path / "loop.pdf", objects)
    walked: list[int] = []
    text = pdfdrawing._Budget.text

    def counted(budget: pdfdrawing._Budget, item: StreamObject) -> bytes:
        walked.append(1)
        return text(budget, item)

    monkeypatch.setattr(pdfdrawing._Budget, "text", counted)
    monkeypatch.setattr(pdfdrawing, "FORMS_MOST", 50)
    monkeypatch.setattr(pdfdrawing, "PIECES_MOST", 30)

    pages = extract_pages(source, tmp_path / "pages")

    assert pages is not None
    assert near(read(pages.files[0]), 200)
    assert len(walked) == 50


def test_happy_path_a_form_without_names_of_its_own_uses_the_pages(tmp_path: Path) -> None:
    bare = stream(b"100 0 0 100 0 0 cm /Dark Do", {"/Subtype": "/Form"})

    pixels = read(page_file(tmp_path, {"Scan": scan(), "Dark": flat(40, (200, 200)), "Bare": bare}, WHOLE + b"/Bare Do"))

    assert near(pixels[:200], 200)
    assert near(pixels[200:], 40)


def test_bad_path_an_unknown_command_a_short_rectangle_and_a_postscript_piece_change_nothing(tmp_path: Path) -> None:
    """Scenarios: S-P20-BAD-PDF-PAGE-AS-SHOWN"""
    # A colour (no command of ours), a clip by a rectangle of three numbers, and a piece that is neither an image nor a form.
    script = stream(b"showpage", {"/Type": "/XObject", "/Subtype": "/PS"})

    shown = page_file(tmp_path, {"Bg": background(), "Script": script}, b"0.5 g 0 0 10 re W n /Script Do /Bg Do")

    pixels = read(shown)
    assert pixels.shape == (400, 200)
    assert near(pixels, 200)
