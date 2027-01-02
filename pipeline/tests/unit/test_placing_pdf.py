"""A PDF atlas laid out from its pages, never read by GDAL; a page stored in an odd form decoded to a TIFF; a broken PDF failing the job
with one clear line (docs/research/M20-import-local.md §3, *PDFs*; the 1923 plan-ghid of 2026-11-12)."""

import zlib
from pathlib import Path

import cv2
import numpy
import pytest
from hcm_pipeline.contract import Errors
from hcm_pipeline.jobs import Done, StepFailedError, Waiting
from hcm_pipeline.placing import maps, pdfpages
from hcm_pipeline.placing.pdfpages import extract_pages
from hcm_pipeline.steps.place import PlaceStep

from tests.fakes.world import PipelineWorld
from tests.synthetic.town import write_map
from tests.unit.pdf_support import (
    RNG,
    SIZE,
    Lock,
    Page,
    Value,
    grey_jpeg,
    image,
    pdf_of,
    raw_page,
    raw_pdf,
    raw_stream,
    read,
    stream,
    write_pdf,
)
from tests.unit.placing_support import originals, series_context
from tests.unit.test_placing_assemble import cut_pages, town_map


def test_happy_path_a_pdf_atlas_beside_a_loose_map_is_laid_out_from_its_pages(world: PipelineWorld, tmp_path: Path) -> None:
    """Scenarios: S-P20-HAPPY-PDF-ATLAS"""
    ctx = series_context(world, tmp_path, ["Harti/plan-ghid 1923.pdf"], {"class": "atlas", "encoding": "grey"})
    folder = originals(ctx) / "Harti"
    folder.mkdir()
    pdf_of(folder / "plan-ghid 1923.pdf", list(cut_pages(town_map((1000, 1000)), 2, 2).values()))
    # A loose map beside the PDF: the overview search found it, and GDAL was then asked to read the PDF itself.
    write_map(folder / "1911.tif", numpy.dstack([town_map((1200, 1200))] * 3), grey=True)

    result = PlaceStep().run(ctx)

    assert isinstance(result, Done)
    report = world.version()["archive"]
    assert isinstance(report, dict)
    assert report["method"] == "atlas"


def test_happy_path_a_page_that_cannot_be_written_as_stored_is_decoded_to_a_tiff(tmp_path: Path) -> None:
    """Scenarios: S-P20-HAPPY-PDF-ATLAS"""
    scan = numpy.arange(1200, dtype=numpy.uint16).reshape(40, 30).astype(numpy.uint8)
    packed = image(zlib.compress(scan.tobytes()), (30, 40), {"/ColorSpace": "/DeviceGray", "/Filter": "/FlateDecode"})
    source = write_pdf(tmp_path / "odd.pdf", [Page({"Im0": packed})])

    pages = extract_pages(source, tmp_path / "pages")

    assert pages is not None
    assert [path.suffix for path in pages.files] == [".tif"]
    assert (read(pages.files[0]) == scan).all()


@pytest.mark.parametrize(
    "facts",
    [
        {"/ColorSpace": ["/Separation", "/Spot", "/DeviceCMYK"]},
        {"/ColorSpace": "/DeviceGray", "/Filter": "/NoSuchDecode"},
        {"/ColorSpace": "/DeviceGray", "/Filter": "/DCTDecode"},
        {"/ColorSpace": "/DeviceGray", "/Width": 31},
        {"/ColorSpace": "/DeviceGray", "/Width": 0},
    ],
    ids=["ink", "filter", "no-jpeg", "cut-short", "empty"],
)
def test_bad_path_a_page_that_cannot_be_decoded_either_is_counted_without_an_image(tmp_path: Path, facts: dict[str, Value]) -> None:
    source = write_pdf(tmp_path / "odd.pdf", [Page({"Im0": image(bytes(1200), (30, 40), facts)})])

    pages = extract_pages(source, tmp_path / "pages")

    assert pages == pdfpages.Pages((), 1)


def test_happy_path_the_largest_image_is_taken_from_forms_too_and_never_a_stencil(tmp_path: Path) -> None:
    small, large = grey_jpeg(numpy.full((10, 10), 20, numpy.uint8)), grey_jpeg(numpy.full((40, 30), 90, numpy.uint8))
    stencil = image(bytes(5000), (200, 200), {"/ImageMask": True})
    form = stream(b"", {"/Subtype": "/Form", "/Resources": {"/XObject": {"/Im1": large}}})
    source = write_pdf(tmp_path / "forms.pdf", [Page({"Im0": small, "Fm0": form, "Ink": stencil})])

    pages = extract_pages(source, tmp_path / "pages")

    assert pages is not None
    assert read(pages.files[0]).shape == (40, 30)


GREY = b"/Type/XObject/Subtype/Image/Width 37/Height 53/BitsPerComponent 8/ColorSpace/DeviceGray"


def scan_of_size() -> numpy.ndarray:
    return RNG.integers(0, 256, (SIZE[1], SIZE[0]), numpy.uint8)


def test_happy_path_forms_that_share_the_pages_own_names_are_read_once_each(tmp_path: Path) -> None:
    """Scenarios: S-P20-HAPPY-PDF-SHARED"""
    # Twenty forms, each of which can draw all twenty again: followed each time, that is 20 to the power of how deep one looks.
    scan, forms = scan_of_size(), range(20)
    names = b"<</XObject<</I 5 0 R%b>>>>" % b"".join(b"/F%d %d 0 R" % (number, 7 + number) for number in forms)
    form = raw_stream(b"/Type/XObject/Subtype/Form/BBox[0 0 9 9]/Resources 6 0 R", b"0 0 1 1 re S")
    objects = raw_page(raw_stream(GREY, scan.tobytes()), [names, *[form for _ in forms]])
    objects[2] = b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 37 53]/Contents 4 0 R/Resources 6 0 R>>"

    pages = extract_pages(raw_pdf(tmp_path / "shared.pdf", objects), tmp_path / "pages")

    assert pages is not None
    assert (read(pages.files[0]) == scan).all()


def test_happy_path_of_images_as_large_the_one_the_page_draws_is_taken(tmp_path: Path) -> None:
    """Scenarios: S-P20-HAPPY-PDF-SHARED"""
    shades = {"Im3": 30, "Im2": 120, "Im1": 210}
    images = {name: grey_jpeg(numpy.full((40, 30), shade, numpy.uint8)) for name, shade in shades.items()}
    drawings = [*(f"q 30 0 0 40 0 0 cm /{name} Do Q".encode() for name in ("Im1", "Im2", "Im3")), b""]
    source = write_pdf(tmp_path / "shared.pdf", [Page(images, drawing, (30, 40)) for drawing in drawings])

    pages = extract_pages(source, tmp_path / "pages")

    assert pages is not None
    # A page that draws none of them gives the first by name.
    assert [read(path)[9, 9] for path in pages.files] == [210, 120, 30, 210]


@pytest.mark.parametrize("length", [b"1000000000", b"999999999999999999", b"40", b"5 0 R", b"-1"])
def test_happy_path_an_image_that_says_a_wrong_length_is_still_read(tmp_path: Path, length: bytes) -> None:
    """Scenarios: S-P20-HAPPY-PDF-DAMAGED"""
    scan = scan_of_size()
    packed = raw_stream(GREY + b"/Filter/FlateDecode", zlib.compress(scan.tobytes()), length)

    pages = extract_pages(raw_pdf(tmp_path / "length.pdf", raw_page(packed, [])), tmp_path / "pages")

    assert pages is not None
    assert (read(pages.files[0]) == scan).all()


@pytest.mark.parametrize("turned", [0, 90])
def test_happy_path_values_kept_in_objects_of_their_own_are_looked_up(tmp_path: Path, turned: int) -> None:
    # Differences between samples of 4 bits: with any of these values missed the pixels come out wrong, or not at all.
    values = RNG.integers(0, 16, (SIZE[1], SIZE[0] + 1), numpy.uint8)
    steps = numpy.diff(values, axis=1, prepend=numpy.uint8(0)) & 15
    facts = (
        b"/Type/XObject/Subtype 6 0 R/Width 7 0 R/Height 8 0 R/BitsPerComponent 9 0 R/ColorSpace 10 0 R/Filter 11 0 R/ImageMask 14 0 R"
        b"/DecodeParms<</Predictor 12 0 R/Colors 13 0 R/BitsPerComponent 9 0 R/Columns 7 0 R>>"
    )
    kept = [b"/Image", b"38", b"53", b"4", b"/DeviceGray", b"[/FlateDecode]", b"2", b"1", b"false"]
    packed = raw_stream(facts, zlib.compress((steps[:, ::2] << 4 | steps[:, 1::2]).tobytes()))
    objects = raw_page(packed, kept, turned)
    objects[2] = objects[2].replace(b"/MediaBox[0 0 37 53]", b"/MediaBox[0 0 38 53]")
    objects[3] = raw_stream(b"", b"q 38 0 0 53 0 0 cm /I Do Q")

    pages = extract_pages(raw_pdf(tmp_path / "kept.pdf", objects), tmp_path / "pages")

    assert pages is not None
    assert (read(pages.files[0]) == numpy.rot90(values * 17, k=-turned // 90)).all()


def test_happy_path_a_stream_that_says_it_is_not_encrypted_is_read_in_a_file_that_is_not(tmp_path: Path) -> None:
    scan = scan_of_size()
    facts: dict[str, Value] = {
        "/ColorSpace": "/DeviceGray",
        "/Filter": ["/Crypt", "/FlateDecode"],
        "/DecodeParms": [{"/Name": "/Identity"}, {}],
    }
    page = Page({"Im0": image(zlib.compress(scan.tobytes()), SIZE, facts)})

    plain = extract_pages(write_pdf(tmp_path / "plain.pdf", [page]), tmp_path / "plain")
    # In an encrypted file pypdf takes such a stream for an encrypted one, and would give noise.
    locked = extract_pages(write_pdf(tmp_path / "locked.pdf", [page], Lock("")), tmp_path / "locked")

    assert plain is not None
    assert (read(plain.files[0]) == scan).all()
    assert locked == pdfpages.Pages((), 1)


@pytest.mark.parametrize("algorithm", ["RC4-40", "RC4-128", "AES-128", "AES-256-R5", "AES-256"])
def test_happy_path_every_kind_of_owner_lock_is_read(tmp_path: Path, algorithm: str) -> None:
    """Scenarios: S-P20-HAPPY-PDF"""
    scan = numpy.full((40, 30), 90, numpy.uint8)
    source = pdf_of(tmp_path / "locked.pdf", [scan], Lock("", algorithm))

    pages = extract_pages(source, tmp_path / "pages")

    assert pages is not None
    assert pages.files[0].read_bytes() == cv2.imencode(".jpg", scan)[1].tobytes()
    assert extract_pages(pdf_of(tmp_path / "closed.pdf", [scan], Lock("user-secret-y", algorithm)), tmp_path / "none") is None


def test_happy_path_a_pdf_that_lost_its_last_bytes_still_gives_its_pages(tmp_path: Path) -> None:
    whole = pdf_of(tmp_path / "whole.pdf", [numpy.full((40, 30), 90, numpy.uint8)]).read_bytes()
    source = tmp_path / "cut.pdf"
    source.write_bytes(whole[: whole.rindex(b"xref", 0, whole.rindex(b"startxref"))])

    pages = extract_pages(source, tmp_path / "pages")

    assert pages is not None
    assert [path.suffix for path in pages.files] == [".jpg"]


@pytest.mark.parametrize("lock", [None, Lock("")], ids=["plain", "encrypted"])
def test_bad_path_a_pdf_cut_short_of_every_image_or_of_how_it_is_encrypted_is_refused(tmp_path: Path, lock: Lock | None) -> None:
    """Scenarios: S-P20-BAD-PDF-BROKEN"""
    whole = pdf_of(tmp_path / "whole.pdf", [numpy.full((40, 30), 90, numpy.uint8)], lock).read_bytes()
    source = tmp_path / "cut.pdf"
    source.write_bytes(
        whole[: whole.rindex(b"xref", 0, whole.rindex(b"startxref"))] if lock else whole.replace(b"/DCTDecode", b"/NoDecoder")[:-30]
    )

    with pytest.raises(StepFailedError) as failed:
        extract_pages(source, tmp_path / "pages")

    assert failed.value.code == Errors.ARCHIVE_CORRUPT
    assert "cut.pdf is not a readable PDF" in str(failed.value)


@pytest.mark.parametrize("content", [b"", b"%PDF-1.7\n1 0 obj truncated"])
def test_bad_path_a_broken_pdf_fails_the_job_with_one_clear_line(world: PipelineWorld, tmp_path: Path, content: bytes) -> None:
    """Scenarios: S-P20-BAD-PDF-BROKEN"""
    ctx = series_context(world, tmp_path, ["Harti/broken.pdf"], {"class": "atlas", "encoding": "grey"})
    (originals(ctx) / "Harti").mkdir()
    (originals(ctx) / "Harti" / "broken.pdf").write_bytes(b"%PDF-" + content if content else b"%PDF-")

    with pytest.raises(StepFailedError) as failed:
        PlaceStep().run(ctx)

    assert failed.value.code == Errors.ARCHIVE_CORRUPT
    assert "broken.pdf is not a readable PDF" in str(failed.value)


@pytest.mark.parametrize("series_class", ["atlas", "pieces"])
def test_bad_path_an_atlas_or_pieces_pdf_that_needs_a_password_waits_for_a_person(
    world: PipelineWorld, tmp_path: Path, series_class: str
) -> None:
    """Scenarios: S-P20-BAD-PDF-PASSWORD"""
    ctx = series_context(world, tmp_path, ["locked.pdf"], {"class": series_class, "encoding": "grey"})
    locked = Lock("user-secret-y")
    pdf_of(originals(ctx) / "locked.pdf", [numpy.full((40, 30), 90, numpy.uint8)], locked)

    assert isinstance(PlaceStep().run(ctx), Waiting)
    help_item = world.version()["help"]
    assert isinstance(help_item, dict)
    assert help_item["note"] == maps.PDF_LOCKED


def test_bad_path_an_atlas_pdf_with_no_page_image_has_nothing_to_lay_out(world: PipelineWorld, tmp_path: Path) -> None:
    ctx = series_context(world, tmp_path, ["text.pdf"], {"class": "atlas", "encoding": "grey"})
    pdf_of(originals(ctx) / "text.pdf", [None])

    assert isinstance(PlaceStep().run(ctx), Waiting)
    help_item = world.version()["help"]
    assert isinstance(help_item, dict)
    assert help_item["note"] == maps.NO_PAGES
