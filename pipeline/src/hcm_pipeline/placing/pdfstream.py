"""An image stream's bytes with its simple filters undone (docs/research/M20-import-local.md §3, *PDFs*).

pypdf gives a stream's bytes as the file holds them, already decrypted; its own image code needs Pillow and its filters stop at 75 MB,
so neither is used. `pdffilters.py` undoes what only packs bytes, never past what the image can use, and what is left is a picture in its
own encoding (JPEG, JPEG 2000, fax, JBIG2) or plain samples.
"""

from collections.abc import Callable
from dataclasses import dataclass
from itertools import takewhile, zip_longest
from typing import Final

import numpy
from pypdf.generic import ArrayObject, DictionaryObject, PdfObject, StreamObject

from hcm_pipeline.placing import pdffilters
from hcm_pipeline.placing.pdfium import Filter, UInt8Array
from hcm_pipeline.placing.pdfvalues import PdfImageError

JPEG: Final = "/DCTDecode"
JPEG2000: Final = "/JPXDecode"
FAX: Final = "/CCITTFaxDecode"
JBIG2: Final = "/JBIG2Decode"
# The filters that are a picture's own encoding (at most one, the last; none: plain samples).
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
# Not a packing: how the stream is encrypted.
CRYPT: Final = "/Crypt"
# How a picture file starts: a stream that says it is one and is not (damaged, or decrypted wrongly) is no picture.
STARTS: Final = {JPEG: (b"\xff\xd8",), JPEG2000: (b"\xff\x4f\xff\x51", b"\x00\x00\x00\x0cjP  ")}
# What a filter under another may give at most: so many times the bytes the last one may, and a little more for a small image. The text
# forms double the data; no packing makes it three times as long.
BETWEEN_TIMES: Final = 3
BETWEEN_MORE: Final = 1 << 26


@dataclass(frozen=True)
class Encoded:
    """A stream's bytes once its simple filters are undone: a picture in its own `codec`, or plain samples (`codec` empty)."""

    data: UInt8Array
    codec: str
    parms: DictionaryObject


def _listed(value: PdfObject | None) -> list[PdfObject | None]:
    """`/Filter` and `/DecodeParms` hold one value or an array of them."""
    found = None if value is None else value.get_object()
    return [item.get_object() for item in found] if isinstance(found, ArrayObject) else [found]


def _encrypted(stream: StreamObject) -> bool:
    """The stream is from a file that is encrypted."""
    return stream.indirect_reference is not None and bool(stream.indirect_reference.pdf.is_encrypted)


def _filters(stream: StreamObject) -> list[Filter]:
    """The stream's filters by their full names, in the order they are undone, each with its parameters."""
    names = [str(name) for name in _listed(stream.get("/Filter")) if name is not None]
    parms = _listed(stream.get("/DecodeParms"))[: len(names)]
    return [
        (SHORT_NAMES.get(name, name), parm if isinstance(parm, DictionaryObject) else DictionaryObject())
        for name, parm in zip_longest(names, parms)
    ]


def _packings(stream: StreamObject) -> list[Filter]:
    """The stream's filters without `/Crypt`, which only says that the stream is not encrypted: where the file is, pypdf has decrypted it
    all the same, and noise is left."""
    filters = _filters(stream)
    kept = [item for item in filters if item[0] != CRYPT]
    if len(kept) < len(filters) and _encrypted(stream):
        raise PdfImageError("the image is encrypted in another way than its file")
    return kept


def _split(filters: list[Filter]) -> tuple[list[Filter], Filter]:
    """The simple filters, undone first, and the picture's own encoding after them (one without a name when there is none)."""
    packed = list(takewhile(lambda item: item[0] in pdffilters.UNDO, filters))
    rest = filters[len(packed) :] or [("", DictionaryObject())]
    if len(rest) > 1 or rest[0][0] not in CODECS:
        raise PdfImageError(f"the image's filters are not ones we undo: {[name for name, _ in filters]}")
    return packed, rest[0]


def _unpacked(packed: list[Filter], data: bytes, most: int) -> UInt8Array:
    """The bytes with their simple filters undone, `most` of them at most."""
    found: bytes | UInt8Array = data
    for left, (name, parms) in enumerate(packed, start=1 - len(packed)):
        found = pdffilters.undone(name, parms, bytes(found), BETWEEN_TIMES * most + BETWEEN_MORE if left else most)
    return numpy.frombuffer(found, numpy.uint8)


def encoded(stream: StreamObject, most: Callable[[str], int]) -> Encoded:
    """The image stream with its simple filters undone; `most` says how many bytes a picture of an encoding can have."""
    packed, (codec, parms) = _split(_packings(stream))
    limit = most(codec)
    # The bytes as the file holds them, decrypted: `get_data` of the encoded stream would undo the filters itself.
    data = _unpacked(packed, StreamObject.get_data(stream), limit)
    if not data[:16].tobytes().startswith(STARTS.get(codec, b"")):
        raise PdfImageError(f"the image says it is {codec} and is not")
    if codec and packed and len(data) >= limit:
        raise PdfImageError(f"a {codec} picture that unpacks to more than {limit} bytes")
    return Encoded(data, codec, parms)
