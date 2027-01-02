"""PDFs written for the tests, every image stored exactly as a test says (pypdf writes the file around it)."""

from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import cv2
import numpy
from hcm_pipeline.placing.pdfimage import PdfImage, Stored
from hcm_pipeline.placing.pdfpixels import Pixels
from hcm_pipeline.raster import gdal
from pypdf import PdfWriter
from pypdf.generic import (
    ArrayObject,
    BooleanObject,
    ByteStringObject,
    DictionaryObject,
    FloatObject,
    NameObject,
    NumberObject,
    PdfObject,
    StreamObject,
)

WIDTH, HEIGHT = SIZE = (37, 53)
RNG = numpy.random.default_rng(5)

# What a test writes in a dictionary: a name starts with a slash.
Value = str | bytes | bool | int | float | list["Value"] | dict[str, "Value"] | StreamObject


@dataclass(frozen=True)
class Lock:
    """The passwords a PDF is encrypted with, and how."""

    user: str
    algorithm: str = "AES-256"


@dataclass
class Page:
    """A page that draws `content` with its named images."""

    images: dict[str, StreamObject]
    content: bytes = b""
    size: tuple[float, float] = (200, 200)
    extra: dict[str, Value] = field(default_factory=dict)


def _array(value: list[Value]) -> PdfObject:
    return ArrayObject(value_of(item) for item in value)


def _dictionary(value: dict[str, Value]) -> PdfObject:
    return DictionaryObject({NameObject(key): value_of(item) for key, item in value.items()})


MAKERS: dict[type, Callable[[Any], PdfObject]] = {
    bool: BooleanObject,
    int: NumberObject,
    float: FloatObject,
    str: NameObject,
    bytes: ByteStringObject,
    list: _array,
    dict: _dictionary,
    StreamObject: lambda value: value,
}


def value_of(value: Value) -> PdfObject:
    return MAKERS[type(value)](value)


def stream(data: bytes, entries: dict[str, Value] | None = None) -> StreamObject:
    """A stream whose bytes are `data` as they are, whatever filters `entries` names."""
    found = StreamObject()
    found.set_data(data)
    found.update({NameObject(key): value_of(value) for key, value in (entries or {}).items()})
    return found


def image(data: bytes, size: tuple[int, int], entries: dict[str, Value]) -> StreamObject:
    """An image of `size` (width, height)."""
    return stream(data, {"/Type": "/XObject", "/Subtype": "/Image", "/Width": size[0], "/Height": size[1], **entries})


def grey_jpeg(pixels: numpy.ndarray) -> StreamObject:
    size = (pixels.shape[1], pixels.shape[0])
    facts: dict[str, Value] = {"/ColorSpace": "/DeviceGray", "/BitsPerComponent": 8, "/Filter": "/DCTDecode"}
    return image(cv2.imencode(".jpg", pixels)[1].tobytes(), size, facts)


def _filled(writer: PdfWriter, value: DictionaryObject) -> PdfObject:
    value.update({key: _added(writer, value.raw_get(key)) for key in list(value)})
    return writer._add_object(value) if isinstance(value, StreamObject) else value


def _added(writer: PdfWriter, value: PdfObject) -> PdfObject:
    """`value` with every stream in it an object of the file, as a PDF asks."""
    if isinstance(value, ArrayObject):
        return ArrayObject(_added(writer, item) for item in value)
    return _filled(writer, value) if isinstance(value, DictionaryObject) else value


def write_pdf(path: Path, pages: list[Page], lock: Lock | None = None) -> Path:
    writer = PdfWriter()
    for page in pages:
        made = writer.add_blank_page(*page.size)
        made[NameObject("/Resources")] = _added(writer, value_of({"/XObject": {f"/{name}": item for name, item in page.images.items()}}))
        made[NameObject("/Contents")] = _added(writer, stream(page.content))
        made.update({NameObject(key): value_of(value) for key, value in page.extra.items()})
    if lock is not None:
        writer.encrypt(lock.user, "owner-secret-x", algorithm=lock.algorithm)
    writer.write(path)
    return path


def raw_pdf(path: Path, objects: list[bytes]) -> Path:
    """A PDF of these objects as they are, numbered from 1, the first one its catalog: what pypdf would not write (a wrong length, a value
    in an object of its own, a list of names that several share)."""
    out, starts = bytearray(b"%PDF-1.7\n"), []
    for number, body in enumerate(objects, start=1):
        starts.append(b"%010d 00000 n \n" % len(out))
        out += b"%d 0 obj\n%b\nendobj\n" % (number, body)
    table = b"xref\n0 %d\n0000000000 65535 f \n%b" % (len(objects) + 1, b"".join(starts))
    end = b"trailer\n<</Size %d/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF\n" % (len(objects) + 1, len(out))
    path.write_bytes(bytes(out) + table + end)
    return path


def raw_stream(facts: bytes, data: bytes, length: bytes | None = None) -> bytes:
    """A stream object; `length` is what it says of itself when that is not the truth."""
    return b"<<%b/Length %b>>\nstream\n%b\nendstream" % (facts, b"%d" % len(data) if length is None else length, data)


def raw_page(image_object: bytes, more: list[bytes], turned: int = 0) -> list[bytes]:
    """The objects of a PDF of one page that draws the image `/I` (object 5) over all of its 37 x 53 points; `more` come from 6 on."""
    page = b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 37 53]/Rotate %d/Contents 4 0 R/Resources<</XObject<</I 5 0 R>>>>>>" % turned
    drawing = raw_stream(b"", b"q 37 0 0 53 0 0 cm /I Do Q")
    return [b"<</Type/Catalog/Pages 2 0 R>>", b"<</Type/Pages/Count 1/Kids[3 0 R]>>", page, drawing, image_object, *more]


def pdf_of(path: Path, pages: list[numpy.ndarray | None], lock: Lock | None = None) -> Path:
    """A PDF whose pages each hold one JPEG (or nothing)."""
    return write_pdf(path, [Page({} if pixels is None else {"Im0": grey_jpeg(pixels)}) for pixels in pages], lock)


def tiff_strip(path: Path, pixels: numpy.ndarray, compression: str) -> bytes:
    """The picture's bytes as a TIFF of one strip packs them: a PDF's fax and LZW filters read the same."""
    height, width = pixels.shape
    bits = ["NBITS=1"] if compression.startswith("CCITT") else []
    driver = gdal.GetDriverByName("GTiff")
    assert driver is not None
    dataset = driver.Create(str(path), width, height, 1, gdal.GDT_Byte, [f"COMPRESS={compression}", f"BLOCKYSIZE={height}", *bits])
    dataset.GetRasterBand(1).WriteArray(pixels)
    dataset.Close()
    with gdal.Open(str(path)) as written:
        band = written.GetRasterBand(1)
        at, length = (int(band.GetMetadataItem(f"BLOCK_{what}_0_0", "TIFF") or 0) for what in ("OFFSET", "SIZE"))
    return path.read_bytes()[at : at + length]


def read(path: Path) -> numpy.ndarray:
    """A picture's pixels in grey."""
    pixels = cv2.imread(str(path), cv2.IMREAD_GRAYSCALE)
    assert pixels is not None
    return pixels


def samples(channels: int, bits: int) -> numpy.ndarray:
    return RNG.integers(0, 1 << bits, (HEIGHT, WIDTH, channels))


def decoded(found: StreamObject) -> Pixels:
    pixels = PdfImage(found).picture()
    assert isinstance(pixels, Pixels)
    return pixels


def stored(found: StreamObject) -> Stored:
    picture = PdfImage(found).picture()
    assert isinstance(picture, Stored)
    return picture
