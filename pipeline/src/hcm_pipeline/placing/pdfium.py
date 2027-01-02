"""PDFium (pypdfium2) asked about one image (docs/research/M20-import-local.md §3, *PDFs*): the image is handed to it in a small PDF written
here, which keeps its reading of the file's structure out of it. It decodes a JBIG2 picture, a fax one whose rows a TIFF cannot hold, and
the rows of a PNG predictor. PDFium is not thread-safe: one call at a time.

PDFium gives up without a word: past a size of its own it hands back bytes still packed, or none (run lengths over 20 MB, a Flate stream
over 1 GB). Whoever asks for bytes here asks for a known number of them and checks that they came.
"""

import ctypes
import threading
from collections.abc import Callable
from io import BytesIO
from typing import Final

import numpy
import pypdfium2
from numpy.typing import NDArray
from pypdf.generic import DictionaryObject, StreamObject

from hcm_pipeline.placing.pdfvalues import PdfImageError, value_in

UInt8Array = NDArray[numpy.uint8]
# A filter's full name and its parameters.
Filter = tuple[str, DictionaryObject]

JBIG2_SHARED: Final = "/JBIG2Globals"
# The shared JBIG2 segments' object in the small PDF below.
SHARED_OBJECT: Final = 6

_PDFIUM: Final = threading.Lock()


def _written(parms: DictionaryObject) -> bytes:
    """A filter's parameters as PDF source: their plain values, and the shared JBIG2 segments where the small PDF keeps them."""
    out = BytesIO()
    plain = DictionaryObject({key: value.get_object() for key, value in parms.items() if key != JBIG2_SHARED})
    plain.write_to_stream(out)
    shared = f"{JBIG2_SHARED} {SHARED_OBJECT} 0 R>>".encode() if JBIG2_SHARED in parms else b">>"
    return out.getvalue().strip().removesuffix(b">>") + shared


def _stream(head: bytes, data: bytes | UInt8Array) -> bytes:
    return b"".join((b"<<", head, b"/Length %d>>\nstream\n" % len(data), data, b"\nendstream"))


def _small_pdf(filtered: Filter, data: bytes | UInt8Array, size: tuple[int, int]) -> bytes:
    """A PDF of one page that draws one image: `data` through its filter, `size` pixels of one bit."""
    name, parms = filtered
    shared = value_in(parms, JBIG2_SHARED)
    head = b"/Type/XObject/Subtype/Image/Width %d/Height %d/ColorSpace/DeviceGray/BitsPerComponent 1" % size
    return _file(
        (
            b"<</Type/Catalog/Pages 2 0 R>>",
            b"<</Type/Pages/Count 1/Kids[3 0 R]>>",
            b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 1 1]/Contents 4 0 R/Resources<</XObject<</I 5 0 R>>>>>>",
            _stream(b"", b"/I Do"),
            _stream(head + b"/Filter" + name.encode() + b"/DecodeParms" + _written(parms), data),
            _stream(b"", shared.get_data() if isinstance(shared, StreamObject) else b""),
        )
    )


def _file(objects: tuple[bytes, ...]) -> bytes:
    """A PDF file of these objects, numbered from 1, the first one its catalog."""
    out = BytesIO()
    out.write(b"%PDF-1.7\n")
    starts = []
    for number, body in enumerate(objects, start=1):
        starts.append(b"%010d 00000 n \n" % out.tell())
        out.writelines((b"%d 0 obj\n" % number, body, b"\nendobj\n"))
    table = out.tell()
    out.write(b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1))
    out.writelines(starts)
    out.write(b"trailer\n<</Size %d/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF\n" % (len(objects) + 1, table))
    return out.getvalue()


def _asked(source: bytes, question: Callable[[pypdfium2.PdfImage], UInt8Array]) -> UInt8Array:
    """PDFium's answer about the one image of `source`."""
    try:
        with _PDFIUM, pypdfium2.PdfDocument(source) as document:
            return question(next(document[0].get_objects([pypdfium2.raw.FPDF_PAGEOBJ_IMAGE])))
    except (pypdfium2.PdfiumError, StopIteration) as error:
        raise PdfImageError(f"PDFium cannot read the image: {error}") from error


def _undone(image: pypdfium2.PdfImage) -> UInt8Array:
    """The image's bytes with its filter undone. The length is asked first, though that decodes them twice: PDFium ends the whole process
    when the buffer it is given is too short."""
    length = pypdfium2.raw.FPDFImageObj_GetImageDataDecoded(image, None, 0)
    room = numpy.empty(length, numpy.uint8)
    pypdfium2.raw.FPDFImageObj_GetImageDataDecoded(image, room.ctypes.data_as(ctypes.c_void_p), length)
    return room


def undone(filtered: Filter, data: bytes, size: int) -> UInt8Array:
    """`data` with its filter undone, which makes `size` bytes of it."""
    found = _asked(_small_pdf(filtered, data, (1, 1)), _undone)
    if found.size != size:
        raise PdfImageError(f"PDFium made {found.size} bytes of an image's data, not {size}")
    return found


def bilevel(filtered: Filter, data: bytes | UInt8Array, size: tuple[int, int]) -> UInt8Array:
    """A JBIG2 or fax picture decoded: (height, width) samples, 0 or 1 as the PDF means them (0 is black in grey)."""
    return _asked(_small_pdf(filtered, data, size), lambda drawn: numpy.asarray(drawn.get_bitmap().to_numpy() >> 7, numpy.uint8))
