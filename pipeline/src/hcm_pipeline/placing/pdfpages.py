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

import io
import re
import sys
from collections.abc import Iterator
from contextlib import AbstractContextManager
from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
from typing import BinaryIO, Final, override

import cv2
from pypdf import Configuration, PageObject, PasswordType, PdfReader, apply_configuration
from pypdf.errors import DeprecationError, PdfReadError, PyPdfError
from pypdf.generic import DictionaryObject, IndirectObject, PdfObject, StreamObject

from hcm_pipeline.contract import Errors
from hcm_pipeline.jobs import StepFailedError
from hcm_pipeline.placing.pdfcompose import Placement, compose, is_as_stored, placements
from hcm_pipeline.placing.pdfimage import PdfImage, Stored
from hcm_pipeline.placing.pdfpixels import Pixels, write_tiff
from hcm_pipeline.placing.pdfvalues import inside, name_in, value_in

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
# A read of more than this is cut to what the file holds before room is made for it.
LONG_READ: Final = 1 << 20
# The text of one page's drawing at most, unpacked: a map drawn in lines over its scan passes the same 75 MB.
DRAWING_BYTES: Final = 300_000_000
# What a file cut short lacks at its end: pypdf then looks for its objects itself, and for the first page list among this many.
LOST_END: Final = b"\ntrailer\n<</Size 10000>>\nstartxref\n0\n%%EOF\n"
# The object that says how a file is encrypted: with the trailer that names it lost, the images would be read as noise.
ENCRYPTED: Final = re.compile(rb"/Filter\s*/Standard\b")


@dataclass(frozen=True)
class Pages:
    """The page images taken out, in page order, and the pages that had none."""

    files: tuple[Path, ...]
    without_image: int


def _of_kind(names: DictionaryObject, kind: str) -> dict[str, StreamObject]:
    """The images or the forms in a list of names."""
    found = {name: value_in(names, name) for name in names}
    return {name: item for name, item in found.items() if isinstance(item, StreamObject) and name_in(item, "/Subtype") == kind}


def _named(page: PageObject) -> Iterator[tuple[str, StreamObject]]:
    """The images a page and the forms in it can draw, by name. Each list of names is read once: forms often share the page's own, and
    a form may even name itself."""
    waiting: list[DictionaryObject] = [page]
    read: dict[int, DictionaryObject] = {}
    while waiting:
        names = inside(inside(waiting.pop(), "/Resources"), "/XObject")
        if id(names) in read:
            continue
        read[id(names)] = names
        waiting.extend(_of_kind(names, "/Form").values())
        yield from _of_kind(names, "/Image").items()


def _images(page: PageObject) -> list[PdfImage]:
    """Every image a page can draw, in the order of their names; stencils are ink, not pictures."""
    images = (PdfImage(item) for _, item in sorted(_named(page), key=lambda named: named[0]))
    return [image for image in images if not image.stencil]


def _largest(page: PageObject, drawn: list[Placement]) -> PdfImage | None:
    """The page's largest image. Of several as large, the one the page itself draws: pages often share one list of all their scans."""
    shown = [placement.image.stream for placement in drawn]
    return max(_images(page), key=lambda image: (image.pixels_in_all, any(image.stream is item for item in shown)), default=None)


def _picture(page: PageObject) -> Stored | Pixels | None:
    """The page's picture: its one image as stored when that is the page, else the page drawn from its images."""
    try:
        drawn = placements(page)
        if not is_as_stored(page, drawn):
            return compose(page, drawn)
        image = _largest(page, drawn)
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


class _File(io.BufferedReader):
    """The PDF's file. A damaged one may say that a stream is longer than the whole file: no room is made for more than there is."""

    def __init__(self, source: Path) -> None:
        super().__init__(io.FileIO(source))
        self.size = source.stat().st_size

    @override
    def read(self, size: int | None = -1, /) -> bytes:
        return super().read(size if size is None or size < LONG_READ else min(size, self.size))


class _Reader(PdfReader):
    """pypdf's reader; of an object whose own length is said to be in itself it then finds the end, as for one that says no length."""

    def __init__(self, stream: BinaryIO) -> None:
        self._being_read: set[int] = set()
        super().__init__(stream)

    @override
    def get_object(self, indirect_reference: int | IndirectObject) -> PdfObject | None:
        number = indirect_reference if isinstance(indirect_reference, int) else indirect_reference.idnum
        if number in self._being_read:
            return None
        self._being_read.add(number)
        try:
            return super().get_object(indirect_reference)
        finally:
            self._being_read.discard(number)


def _reader(handle: BinaryIO) -> PdfReader:
    """The file's structure; of one that lost its end, what its objects still tell."""
    try:
        return _Reader(handle)
    except PyPdfError:
        handle.seek(0)
        whole = handle.read()
        reader = _Reader(BytesIO(whole + LOST_END))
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


def _limits() -> AbstractContextManager[Configuration]:
    """pypdf's limits. It refuses a stream that says it is longer than 75 MB, which a large scan is and a damaged small one may say: here
    the file's own size bounds it (`_File`)."""
    return apply_configuration(
        maximum_declared_stream_length=sys.maxsize,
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
    with _File(source) as handle, _limits():
        opened = _opened(handle, source.name)
        if opened is None:
            return None
        reader, pages = opened
        found = _counted(list(_page_files(reader, pages, target)))
    if not found.files and isinstance(reader.stream, BytesIO):
        raise StepFailedError(Errors.ARCHIVE_CORRUPT, f"{source.name} is not a readable PDF: it is cut short and no page's image is left")
    return found
