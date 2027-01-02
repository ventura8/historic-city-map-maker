"""An image stream's bytes with its simple filters undone (docs/research/M20-import-local.md §3, *PDFs*).

pypdf gives a stream's bytes as the file holds them, already decrypted; its own image code needs Pillow and its filters stop at 75 MB,
so neither is used. PDFium (pypdfium2) undoes the filters instead: the one image is handed to it in a small PDF written here, which
keeps its reading of the file's structure out of it. The same way it decodes a JBIG2 picture, and a fax one whose rows a TIFF cannot
hold. PDFium is not thread-safe: one call at a time.
"""

import ctypes
import threading
from collections.abc import Callable
from dataclasses import dataclass
from io import BytesIO
from itertools import takewhile, zip_longest
from typing import Final

import numpy
import pypdfium2
from numpy.typing import NDArray
from pypdf.generic import ArrayObject, DictionaryObject, PdfObject, StreamObject

UInt8Array = NDArray[numpy.uint8]
# A filter's full name and its parameters.
Filter = tuple[str, DictionaryObject]

JPEG: Final = "/DCTDecode"
JPEG2000: Final = "/JPXDecode"
FAX: Final = "/CCITTFaxDecode"
JBIG2: Final = "/JBIG2Decode"
# The filters that only pack bytes, and the ones that are a picture's own encoding (at most one, the last; none: plain samples).
SIMPLE: Final = frozenset({"/FlateDecode", "/LZWDecode", "/ASCII85Decode", "/ASCIIHexDecode", "/RunLengthDecode"})
CODECS: Final = frozenset({"", JPEG, JPEG2000, FAX, JBIG2})
SHORT_NAMES: Final = {
    "/Fl": "/FlateDecode",
    "/LZW": "/LZWDecode",
    "/A85": "/ASCII85Decode",
    "/AHx": "/ASCIIHexDecode",
    "/RL": "/RunLengthDecode",
    "/DCT": JPEG,
    "/CCF": FAX,
}
# How a picture file starts: a stream that says it is one and is not (damaged, or decrypted wrongly) is no picture.
STARTS: Final = {JPEG: (b"\xff\xd8",), JPEG2000: (b"\xff\x4f\xff\x51", b"\x00\x00\x00\x0cjP  ")}
JBIG2_SHARED: Final = "/JBIG2Globals"
# The shared JBIG2 segments' object in the small PDF below.
SHARED_OBJECT: Final = 6

# `/Predictor 2`: each sample is stored as its difference from the one to its left.
TIFF_PREDICTOR: Final = 2
NARROW_BITS: Final = (2, 4)

_PDFIUM: Final = threading.Lock()


class PdfImageError(ValueError):
    """An image of a PDF that cannot be read: its page is counted without one."""


@dataclass(frozen=True)
class Encoded:
    """A stream's bytes once its simple filters are undone: a picture in its own `codec`, or plain samples (`codec` empty), each still
    the difference from the one to its left when `differences`."""

    data: UInt8Array
    codec: str
    parms: DictionaryObject
    differences: bool = False


def _listed(value: PdfObject | None) -> list[PdfObject | None]:
    """`/Filter` and `/DecodeParms` hold one value or an array of them."""
    found = None if value is None else value.get_object()
    return [item.get_object() for item in found] if isinstance(found, ArrayObject) else [found]


def _filters(stream: StreamObject) -> list[Filter]:
    """The stream's filters by their full names, in the order they are undone, each with its parameters."""
    names = [str(name) for name in _listed(stream.get("/Filter")) if name is not None]
    parms = _listed(stream.get("/DecodeParms"))[: len(names)]
    return [
        (SHORT_NAMES.get(name, name), parm if isinstance(parm, DictionaryObject) else DictionaryObject())
        for name, parm in zip_longest(names, parms)
    ]


def _narrow(parms: DictionaryObject) -> bool:
    """Differences between samples of 2 or 4 bits (TIFF's predictor), which PDFium takes for bytes."""
    return parms.get("/Predictor") == TIFF_PREDICTOR and parms.get("/BitsPerComponent") in NARROW_BITS


def _written(parms: DictionaryObject) -> bytes:
    """A filter's parameters as PDF source: their plain values, and the shared JBIG2 segments where the small PDF keeps them."""
    out = BytesIO()
    plain = DictionaryObject({key: value.get_object() for key, value in parms.items() if key != JBIG2_SHARED})
    plain.write_to_stream(out)
    shared = f"{JBIG2_SHARED} {SHARED_OBJECT} 0 R>>".encode() if JBIG2_SHARED in parms else b">>"
    return out.getvalue().strip().removesuffix(b">>") + shared


def _stream(head: bytes, data: bytes | UInt8Array) -> bytes:
    return b"".join((b"<<", head, b"/Length %d>>\nstream\n" % len(data), data, b"\nendstream"))


def _shared(filters: list[Filter]) -> bytes:
    """The segments a JBIG2 picture shares with others; empty without any."""
    found = [parm[JBIG2_SHARED].get_object() for _, parm in filters if JBIG2_SHARED in parm]
    return b"".join(item.get_data() for item in found if isinstance(item, StreamObject))


def _small_pdf(filters: list[Filter], data: bytes | UInt8Array, size: tuple[int, int]) -> bytes:
    """A PDF of one page that draws one image: `data` through `filters`, `size` pixels of one bit."""
    names = b"".join(name.encode() for name, _ in filters)
    parms = b"".join(_written(parm) for _, parm in filters)
    head = b"/Type/XObject/Subtype/Image/Width %d/Height %d/ColorSpace/DeviceGray/BitsPerComponent 1" % size
    return _file(
        (
            b"<</Type/Catalog/Pages 2 0 R>>",
            b"<</Type/Pages/Count 1/Kids[3 0 R]>>",
            b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 1 1]/Contents 4 0 R/Resources<</XObject<</I 5 0 R>>>>>>",
            _stream(b"", b"/I Do"),
            _stream(head + b"/Filter[" + names + b"]/DecodeParms[" + parms + b"]", data),
            _stream(b"", _shared(filters)),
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
    """The image's bytes with its simple filters undone. The length is asked first, though that decodes them twice: PDFium ends the
    whole process when the buffer it is given is too short."""
    length = pypdfium2.raw.FPDFImageObj_GetImageDataDecoded(image, None, 0)
    room = numpy.empty(length, numpy.uint8)
    pypdfium2.raw.FPDFImageObj_GetImageDataDecoded(image, room.ctypes.data_as(ctypes.c_void_p), length)
    return room


def _split(filters: list[Filter]) -> tuple[list[Filter], Filter]:
    """The simple filters, undone first, and the picture's own encoding after them (one without a name when there is none)."""
    packed = list(takewhile(lambda item: item[0] in SIMPLE, filters))
    rest = filters[len(packed) :] or [("", DictionaryObject())]
    if len(rest) > 1 or rest[0][0] not in CODECS:
        raise PdfImageError(f"the image's filters are not ones we undo: {[name for name, _ in filters]}")
    return packed, rest[0]


def _unpacked(packed: list[Filter], data: UInt8Array) -> tuple[UInt8Array, bool]:
    """The bytes with their simple filters undone, and whether the samples are still differences."""
    if not packed:
        return data, False
    name, parms = packed[-1]
    narrow = _narrow(parms)
    if narrow:
        packed = [*packed[:-1], (name, DictionaryObject())]
    return _asked(_small_pdf(packed, data, (1, 1)), _undone), narrow


def encoded(stream: StreamObject) -> Encoded:
    """The image stream with its simple filters undone."""
    packed, (codec, parms) = _split(_filters(stream))
    # The bytes as the file holds them, decrypted: `get_data` of the encoded stream would undo the filters itself.
    data, narrow = _unpacked(packed, numpy.frombuffer(StreamObject.get_data(stream), numpy.uint8))
    if codec in STARTS and not data[:16].tobytes().startswith(STARTS[codec]):
        raise PdfImageError(f"the image says it is {codec} and is not")
    return Encoded(data, codec, parms, narrow)


def bilevel(image: Encoded, size: tuple[int, int]) -> UInt8Array:
    """A JBIG2 or fax picture decoded: (height, width) samples, 0 or 1 as the PDF means them (0 is black in grey)."""
    source = _small_pdf([(image.codec, image.parms)], image.data, size)
    return _asked(source, lambda drawn: numpy.asarray(drawn.get_bitmap().to_numpy() >> 7, numpy.uint8))
