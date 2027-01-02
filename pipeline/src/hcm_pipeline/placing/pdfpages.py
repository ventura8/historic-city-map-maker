"""An archive PDF's page images (docs/research/M20-import-local.md §3, *PDFs*): taken out as they are stored, never re-encoded.

Each page's largest image is written as it is stored (a `/DCTDecode` stream becomes a JPEG file byte for byte). A file encrypted with
an empty user password (owner restrictions only, as Miorini 1923's Standard handler) is read; one that needs a password is skipped
(`pdf-password`): the worker never asks for one and never tries to crack it. A page with no image (text only, vector drawing), or with
one we cannot read (printing inks, a picture cut short), gives no file and is counted. An image no picture file can hold as it is
(packed samples, JBIG2, a palette, a mask) is decoded once and written as a TIFF with the same pixels, so GDAL can read every page
(`pdfimage.py`). A file that cannot be opened at all (truncated, not a PDF) fails the job with one clear line
(`apiError.imagery.archiveCorrupt`), never a crash. The pages are written to the job's scratch folder, never beside the originals:
every placer reads the pages, never the PDF itself (GDAL's PDF driver in the pipeline image can write, not read, 2026-11-12).
A page whose image is not the page as shown (turned by `/Rotate`, placed stretched, cut into strips) is drawn from its images at full
resolution with its true aspect instead (`pdfcompose.py`, LESSONS 759).

pypdf reads the file's structure. It is pure Python and needs no Pillow as long as its image code is not called, which it is not here.
"""

import re
from collections.abc import Iterator
from contextlib import AbstractContextManager
from dataclasses import dataclass
from io import BytesIO
from itertools import filterfalse
from pathlib import Path
from typing import BinaryIO, Final

import cv2
from pypdf import Configuration, PageObject, PasswordType, PdfReader, apply_configuration
from pypdf.errors import DeprecationError, PdfReadError, PyPdfError
from pypdf.generic import DictionaryObject, StreamObject

from hcm_pipeline.contract import Errors
from hcm_pipeline.jobs import StepFailedError
from hcm_pipeline.placing.pdfcompose import compose, is_as_stored, placements
from hcm_pipeline.placing.pdfimage import PdfImage, Stored
from hcm_pipeline.placing.pdfpixels import Pixels, write_tiff

LOCKED_REASON: Final = "pdf-password"
# What reading a damaged or hostile file raises, in pypdf, PDFium, GDAL (RuntimeError) and OpenCV. Writing a page is outside it: a full
# disk fails the job.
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
# pypdf refuses a stream of more than 75 MB, which a large scan passes: here one is as long as the file at most.
STREAM_BYTES: Final = 75_000_000
# The text of one page's drawing at most, unpacked: a map drawn in lines over its scan passes the same 75 MB.
DRAWING_BYTES: Final = 300_000_000
# What a file cut short lacks at its end: pypdf then looks for its objects itself, and for the first page list among this many.
LOST_END: Final = b"\ntrailer\n<</Size 10000>>\nstartxref\n0\n%%EOF\n"
# The object that says how a file is encrypted: with the trailer that names it lost, the images would be read as noise.
ENCRYPTED: Final = re.compile(rb"/Filter\s*/Standard\b")
# Forms drawn inside forms are looked into this deep.
FORMS_DEEP: Final = 10


@dataclass(frozen=True)
class Pages:
    """The page images taken out, in page order, and the pages that had none."""

    files: tuple[Path, ...]
    without_image: int


def _inside(holder: DictionaryObject, key: str) -> DictionaryObject:
    """The dictionary `holder` keeps under `key`; an empty one when it keeps none."""
    found = holder.get(key, DictionaryObject()).get_object()
    return found if isinstance(found, DictionaryObject) else DictionaryObject()


def _streams(holder: DictionaryObject, kind: str) -> Iterator[StreamObject]:
    """The images or the forms a page's or a form's resources name."""
    for value in _inside(_inside(holder, "/Resources"), "/XObject").values():
        item = value.get_object()
        if isinstance(item, StreamObject) and item.get("/Subtype") == kind:
            yield item


def _images(holder: DictionaryObject, deep: int = FORMS_DEEP) -> Iterator[PdfImage]:
    """Every image a page or a form can draw, forms looked into; stencils are ink, not pictures."""
    yield from filterfalse(lambda image: image.stencil, map(PdfImage, _streams(holder, "/Image")))
    if deep:
        for form in _streams(holder, "/Form"):
            yield from _images(form, deep - 1)


def _picture(page: PageObject) -> Stored | Pixels | None:
    """The page's picture: its one image as stored when that is the page, else the page drawn from its images."""
    try:
        drawn = placements(page)
        if not is_as_stored(page, drawn):
            return compose(page, drawn)
        image = max(_images(page), key=lambda found: found.pixels_in_all, default=None)
        return None if image is None else image.picture()
    except UNREADABLE:
        return None


def _page_file(page: PageObject, prefix: Path) -> Path | None:
    picture = _picture(page)
    if picture is None:
        return None
    if isinstance(picture, Pixels):
        return write_tiff(prefix.with_suffix(".tif"), picture)
    target = prefix.with_suffix(picture.suffix)
    with target.open("wb") as handle:
        handle.writelines(picture.parts)
    return target


def _reader(handle: BinaryIO) -> PdfReader:
    """The file's structure; of one that lost its end, what its objects still tell."""
    try:
        return PdfReader(handle)
    except PyPdfError:
        handle.seek(0)
        whole = handle.read()
        reader = PdfReader(BytesIO(whole + LOST_END))
        if ENCRYPTED.search(whole) and not reader.is_encrypted:
            raise PdfReadError("it is encrypted, and the end that says how is lost") from None
        return reader


def _opened(handle: BinaryIO, name: str) -> tuple[PdfReader, list[PageObject]] | None:
    """The file and its pages; None when it needs a password."""
    try:
        reader = _reader(handle)
        if reader.is_encrypted and reader.decrypt("") == PasswordType.NOT_DECRYPTED:
            return None
        return reader, list(reader.pages)
    except UNREADABLE as error:
        raise StepFailedError(Errors.ARCHIVE_CORRUPT, f"{name} is not a readable PDF: {str(error)[:160]}") from error


def _limits(size: int) -> AbstractContextManager[Configuration]:
    """pypdf's limits for a file of `size` bytes."""
    return apply_configuration(
        maximum_declared_stream_length=max(STREAM_BYTES, size + len(LOST_END)),
        zlib_maximum_output_length=DRAWING_BYTES,
        array_based_stream_maximum_output_length=DRAWING_BYTES,
    )


def _page_files(reader: PdfReader, pages: list[PageObject], target: Path) -> Iterator[Path | None]:
    for number, page in enumerate(pages, start=1):
        yield _page_file(page, target / f"page-{number:04d}")
        # pypdf keeps every object it has read: without this, every scan of the file.
        reader.resolved_objects.clear()


def _counted(written: list[Path | None]) -> Pages:
    files = tuple(path for path in written if path is not None)
    return Pages(files, len(written) - len(files))


def extract_pages(source: Path, target: Path) -> Pages | None:
    """Every page's largest image under `target` (`page-0001.jpg`, ...); None when the PDF needs a password; `StepFailedError` when
    the file is no readable PDF."""
    target.mkdir(parents=True, exist_ok=True)
    with source.open("rb") as handle, _limits(source.stat().st_size):
        opened = _opened(handle, source.name)
        if opened is None:
            return None
        reader, pages = opened
        found = _counted(list(_page_files(reader, pages, target)))
    if not found.files and isinstance(reader.stream, BytesIO):
        raise StepFailedError(Errors.ARCHIVE_CORRUPT, f"{source.name} is not a readable PDF: it is cut short and no page's image is left")
    return found
