"""One image of a PDF page (docs/research/M20-import-local.md §3, *PDFs*): written as the file stores it where a picture file can say the
same (JPEG, JPEG 2000, and a fax picture behind a TIFF header), else decoded.

pypdf reads the image's dictionary; its own image code is not used (it needs Pillow). The samples come from `pdffilters.py` (packed
ones), PDFium (JBIG2) or GDAL (JPEG, JPEG 2000) and become pixels in `pdfpixels.py`.
"""

import struct
import uuid
from dataclasses import dataclass
from functools import cached_property
from typing import Final

import cv2
import numpy
from pypdf.generic import ArrayObject, PdfObject, StreamObject

from hcm_pipeline.placing import pdfium, pdfpixels, pdfstream
from hcm_pipeline.placing.pdffilters import BYTE, WORD
from hcm_pipeline.placing.pdfium import UInt8Array
from hcm_pipeline.placing.pdfpixels import GREY, RGB, Pixels, Samples, Space
from hcm_pipeline.placing.pdfstream import Encoded
from hcm_pipeline.placing.pdfvalues import PdfImageError, flag_in, number_in, numbers_of, value_in
from hcm_pipeline.raster import gdal

# An image larger than this (31,000 x 31,000 px) is refused before a byte of it is decoded.
IMAGE_MAX_PX: Final = 1_000_000_000
# What a picture in an encoding of its own may take at most: its pixels in four channels of 16 bits, and what comes with a small one.
CODED_PX_BYTES: Final = 8
CODED_MORE: Final = 1 << 26
# A JPEG says itself how its colours are coded; for a PDF whose `/ColorTransform` says otherwise than these the file alone is wrong.
UNTOLD: Final = -1
TRANSFORMS: Final = {GREY: (UNTOLD, 0, 1), RGB: (UNTOLD, 1), pdfpixels.CMYK: (UNTOLD, 0)}
# What GDAL calls a JPEG of four inks, plain or coded as brightness and colour, and the setting that keeps it from making RGB of them.
YCCK: Final = "YCbCrK"
INKS: Final = ("CMYK", YCCK)
AS_RGB: Final = "GDAL_JPEG_TO_RGB"
# GDAL refuses a progressive JPEG that libjpeg needs more than 500 MB for (about 9,400 x 9,400 px in full colour) unless libjpeg is given
# more: two bytes for each of four inks of `IMAGE_MAX_PX`, rounded up.
JPEG_MEMORY: Final = "JPEGMEM"
JPEG_MOST: Final = "9000M"
INVERTED: Final = [1.0, 0.0]
# The two entries of a fax picture's palette that only swap black and white, and the ones that change nothing.
WHITE_BLACK: Final = [[255, 255, 255], [0, 0, 0]]
BLACK_WHITE: Final = [[0, 0, 0], [255, 255, 255]]
# A TIFF header's fields: a 16-bit and a 32-bit value.
SHORT: Final = 3
LONG: Final = 4
# The field that says where the picture's bytes start: right after the header.
STRIP_AT: Final = 273


@dataclass(frozen=True)
class Stored:
    """A picture file's bytes, as the PDF holds them, and its suffix."""

    suffix: str
    parts: tuple[bytes | UInt8Array, ...]


def _fax_header(size: tuple[int, int], length: int, way: int, black_is_one: bool) -> bytes:
    """A TIFF header in front of a fax picture's own bytes (ITU T.4 when `way` is 0 or more, T.6 under 0)."""
    width, height = size
    fields = [
        (256, LONG, width),
        (257, LONG, height),
        (258, SHORT, 1),
        (259, SHORT, 4 if way < 0 else 3),
        (262, SHORT, int(black_is_one)),
        (266, SHORT, 1),
        (STRIP_AT, LONG, 0),
        (278, LONG, height),
        (279, LONG, length),
        *([(292, LONG, 1)] if way > 0 else []),
    ]
    size_of_all = 8 + 2 + 12 * len(fields) + 4
    entries = (struct.pack("<HHLL", tag, kind, 1, size_of_all if tag == STRIP_AT else value) for tag, kind, value in fields)
    return struct.pack("<2sHLH", b"II", 42, 8, len(fields)) + b"".join(entries) + struct.pack("<L", 0)


def _inks(samples: Samples) -> Samples:
    """YCCK samples as the CMYK they code: the three colours of a YCbCr picture, each taken from white; the black is as it is."""
    colours = cv2.cvtColor(samples[:, :, [0, 2, 1]], cv2.COLOR_YCrCb2RGB)
    return numpy.dstack((pdfpixels.TOP - colours, samples[:, :, 3]))


def _coding(name: str) -> str:
    """The colours a picture file says it stores."""
    with gdal.Open(name) as dataset:
        return dataset.GetMetadataItem("SOURCE_COLOR_SPACE", "IMAGE_STRUCTURE") or ""


def _entries(table: gdal.ColorTable, size: int) -> UInt8Array:
    """A JPEG 2000's own palette as `size` colours, black past its end."""
    colours = [table.GetColorEntry(index)[:3] for index in range(min(table.GetCount(), size))]
    return numpy.array(colours + [(0, 0, 0)] * (size - len(colours)), numpy.uint8)


def _read(name: str) -> tuple[Samples, int]:
    """GDAL's samples of a picture file, (height, width, channels), and how many bits each has; the colours of one with a palette."""
    with gdal.Open(name) as dataset:
        if dataset.RasterXSize * dataset.RasterYSize > IMAGE_MAX_PX:
            raise PdfImageError(f"an image of {dataset.RasterXSize} x {dataset.RasterYSize} px")
        band = dataset.GetRasterBand(1)
        bits = band.GetMetadataItem("NBITS", "IMAGE_STRUCTURE") or (BYTE if band.DataType == gdal.GDT_Byte else WORD)
        samples = dataset.ReadAsArray(interleave="pixel")
        table = band.GetColorTable()
        if table is not None:
            return _entries(table, numpy.iinfo(samples.dtype).max + 1)[samples], BYTE
    return samples.reshape(*samples.shape[:2], -1), int(bits)


def _by_gdal(data: UInt8Array) -> tuple[Samples, int]:
    """A JPEG's or a JPEG 2000's samples and how many bits each has: grey, RGB, or the CMYK a JPEG stores (GDAL would make RGB of it)."""
    name = f"/vsimem/hcm-{uuid.uuid4().hex}"
    with gdal.VSIFile(name, "wb") as handle:
        handle.write(data.data)
    try:
        coding = _coding(name)
        gdal.SetThreadLocalConfigOption(AS_RGB, "NO" if coding in INKS else None)
        gdal.SetThreadLocalConfigOption(JPEG_MEMORY, JPEG_MOST)
        samples, bits = _read(name)
    finally:
        gdal.SetThreadLocalConfigOption(AS_RGB, None)
        gdal.SetThreadLocalConfigOption(JPEG_MEMORY, None)
        gdal.Unlink(name)
    return _inks(samples) if coding == YCCK else samples, bits


class PdfImage:
    """An image XObject: what its dictionary says, and its picture."""

    def __init__(self, stream: StreamObject) -> None:
        self.stream = stream
        self.width, self.height = (number_in(stream, key) for key in ("/Width", "/Height"))
        self.stencil = flag_in(stream, "/ImageMask")
        self.bits = 1 if self.stencil else number_in(stream, "/BitsPerComponent", BYTE)
        self.decode = numbers_of(stream.get("/Decode"))

    @cached_property
    def space(self) -> Space:
        return pdfpixels.space_of(self.stream.get("/ColorSpace")) if not self.stencil else pdfpixels.plain(GREY)

    @property
    def pixels_in_all(self) -> int:
        return self.width * self.height

    def _mask(self) -> PdfObject | None:
        """What says how opaque the image is: a soft mask first, a stencil or a range of colours second."""
        found = [value_in(self.stream, key) for key in ("/SMask", "/Mask")]
        return next((item for item in found if isinstance(item, StreamObject | ArrayObject)), None)

    @property
    def has_mask(self) -> bool:
        return self._mask() is not None

    @property
    def finest(self) -> tuple[int, int]:
        """The image's width and height, or its mask's where that is finer: a coarse colour is often cut to shape by a fine mask."""
        mask = self._mask()
        if not isinstance(mask, StreamObject):
            return self.width, self.height
        return max(self.width, number_in(mask, "/Width")), max(self.height, number_in(mask, "/Height"))

    def _most(self, codec: str) -> int:
        """The bytes this image can have once unpacked: exactly those of its samples, or what a picture file of its size stays under."""
        if codec:
            return CODED_PX_BYTES * self.pixels_in_all + CODED_MORE
        return pdfpixels.row_bytes(self.width, self.space.channels, self.bits) * self.height

    def _encoded(self) -> Encoded:
        if not 0 < self.pixels_in_all <= IMAGE_MAX_PX:
            raise PdfImageError(f"an image of {self.width} x {self.height} px")
        found = pdfstream.encoded(self.stream, self._most)
        if found.codec == pdfstream.FAX and not found.parms:
            raise PdfImageError("a fax picture without its parameters")
        return found

    def picture(self) -> Stored | Pixels:
        """The image as a file of its own, byte for byte, when that shows the same; else its pixels."""
        found = self._encoded()
        ways = {pdfstream.JPEG: self._jpeg, pdfstream.JPEG2000: self._jpeg2000, pdfstream.FAX: self._fax}
        stored = ways[found.codec](found) if found.codec in ways and self._mask() is None else None
        return stored or self._decoded(found)

    def _jpeg(self, found: Encoded) -> Stored | None:
        """Not when its colours are coded another way than a JPEG file says, nor when `/Decode` changes them: a CMYK one is kept all the
        same, since programs expect its samples reversed, which is what such a `/Decode` says."""
        kind = self.space.kind
        if number_in(found.parms, "/ColorTransform", UNTOLD) not in TRANSFORMS.get(kind, ()):
            return None
        return Stored(".jpg", (found.data,)) if kind == pdfpixels.CMYK or self._unchanged() else None

    def _unchanged(self) -> bool:
        """`/Decode` says nothing, or what it is without one."""
        return self.decode in ([], [0.0, 1.0] * self.space.channels)

    def _jpeg2000(self, found: Encoded) -> Stored | None:
        return Stored(".jp2", (found.data,))

    def _fax(self, found: Encoded) -> Stored | None:
        """Black and white either way round, which the TIFF header says; not rows that start on a byte, nor a palette of other colours."""
        swapped = self._swapped()
        if swapped is None or flag_in(found.parms, "/EncodedByteAlign"):
            return None
        black_is_one = flag_in(found.parms, "/BlackIs1") != swapped
        way = number_in(found.parms, "/K")
        return Stored(".tif", (_fax_header((self.width, self.height), len(found.data), way, black_is_one), found.data))

    def _swapped(self) -> bool | None:
        """Whether `/Decode` and the palette swap black and white; None when the palette has other colours."""
        two = self._two_colours()
        if two not in (BLACK_WHITE, WHITE_BLACK):
            return None
        return (self.decode == INVERTED) != (two == WHITE_BLACK)

    def _bilevel_space(self) -> Space:
        """A picture of two shades is read whatever it is printed with: an ink's (`/Separation`) as grey."""
        try:
            return self.space
        except PdfImageError:
            return pdfpixels.plain(GREY)

    def _two_colours(self) -> list[list[int]]:
        """What samples 0 and 1 show."""
        space = self._bilevel_space()
        if space.palette is None or space.entries is None:
            return BLACK_WHITE
        two: list[list[int]] = pdfpixels.as_rgb(Pixels(space.palette.kind, space.entries[None, :2]))[0].tolist()
        return two

    def _samples(self, found: Encoded) -> tuple[Samples, int, Space]:
        """The image's samples, how many bits each has, and what they are colours of."""
        if found.codec in (pdfstream.JPEG, pdfstream.JPEG2000):
            return self._coded(*_by_gdal(found.data))
        size = (self.width, self.height)
        if found.codec:
            return pdfium.bilevel((found.codec, found.parms), found.data, size)[:, :, None], 1, self._bilevel_space()
        samples = pdfpixels.unpacked(found.data, size, self.space.channels, self.bits)
        return samples, self.bits, self.space

    def _coded(self, samples: Samples, bits: int) -> tuple[Samples, int, Space]:
        """A JPEG's or JPEG 2000's own samples of at most 8 bits, an opacity channel left out."""
        if bits > BYTE:
            samples = (samples >> (bits - BYTE)).astype(numpy.uint8)
        space = self._told(samples.shape[2])
        return numpy.ascontiguousarray(samples[:, :, : space.channels]), min(bits, BYTE), space

    def _told(self, count: int) -> Space:
        """What a picture file's `count` channels are: the PDF's colour space when they are enough for it, else what their number says."""
        if value_in(self.stream, "/ColorSpace") is not None and self.space.channels <= count:
            return self.space
        return pdfpixels.plain(RGB if count >= pdfpixels.CHANNELS[RGB] else GREY)

    def _decoded(self, found: Encoded) -> Pixels:
        samples, bits, space = self._samples(found)
        # Before the colours: they may take the samples' place.
        alpha = self._alpha(samples, space)
        pixels = self._coloured(found, samples, bits, space)
        return pixels if alpha is None else pdfpixels.masked(pixels, alpha)

    def _coloured(self, found: Encoded, samples: Samples, bits: int, space: Space) -> Pixels:
        return pdfpixels.coloured(samples, bits, space, [] if found.codec == pdfstream.JPEG2000 else self.decode)

    def _unmasked(self) -> Pixels:
        """The image's pixels, its own mask not looked at: a mask has none, and one that names itself would be followed for ever."""
        found = self._encoded()
        return self._coloured(found, *self._samples(found))

    def _alpha(self, samples: Samples, space: Space) -> UInt8Array | None:
        mask = self._mask()
        if isinstance(mask, StreamObject):
            return PdfImage(mask).opacity()
        return self._keyed(samples, space, numbers_of(mask)) if mask is not None else None

    def _keyed(self, samples: Samples, space: Space, ranges: list[float]) -> UInt8Array | None:
        """Clear where every channel is within its range of `ranges`; only for bytes that are colours, as before."""
        if space.palette is not None or samples.dtype != numpy.uint8 or len(ranges) != 2 * samples.shape[2]:
            return None
        clear = numpy.ones(samples.shape[:2], numpy.bool)
        for at, (low, high) in enumerate(zip(ranges[::2], ranges[1::2], strict=True)):
            clear &= (samples[:, :, at] >= low) & (samples[:, :, at] <= high)
        return numpy.where(clear, 0, pdfpixels.TOP).astype(numpy.uint8)

    def opacity(self) -> UInt8Array:
        """This image as another's mask: a stencil paints where it is 0, a soft mask's grey is how opaque."""
        pixels = self._unmasked()
        grey = numpy.asarray(pdfpixels.high_byte(pixels.values)[:, :, 0], numpy.uint8)
        return ~grey if self.stencil else grey

    def drawn(self) -> tuple[UInt8Array, UInt8Array | None]:
        """(height, width, 3) pixels and how opaque each is, in the mask's own size; None without a mask."""
        found = self._encoded()
        samples, bits, space = self._samples(found)
        # Before the colours: they may take the samples' place.
        alpha = self._alpha(samples, space)
        return pdfpixels.as_rgb(self._coloured(found, samples, bits, space)), alpha

    def rgb(self) -> UInt8Array:
        """(height, width, 3) pixels; a mask hides nothing."""
        return pdfpixels.as_rgb(self._unmasked())
