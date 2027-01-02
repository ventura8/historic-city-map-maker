"""A PDF image's samples made pixels (docs/research/M20-import-local.md §3, *PDFs*): unpacked from 1, 2, 4, 8 or 16 bits, put through
the image's `/Decode` array and kept in the colour space it is stored in, then written as a TIFF that GDAL reads.

Nothing is lost on the way: grey keeps its 16 bits, a palette stays a palette, CMYK and Lab stay so (GDAL gives them as RGB). Only
16-bit colour is reduced, to its high byte. A large scan is worked through `ROWS` rows at a time.
"""

from collections.abc import Callable, Sequence
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Any, Final

import cv2
import numpy
from numpy.typing import NDArray
from pypdf.generic import ArrayObject, ByteStringObject, DictionaryObject, PdfObject, StreamObject, TextStringObject

from hcm_pipeline.placing.pdfstream import PdfImageError
from hcm_pipeline.raster import gdal
from hcm_pipeline.rasters import GTIFF_OPTIONS, driver_of

UInt8Array = NDArray[numpy.uint8]
Samples = NDArray[Any]
Ranges = tuple[tuple[float, float], ...]

GREY: Final = "MINISBLACK"
RGB: Final = "RGB"
CMYK: Final = "CMYK"
LAB: Final = "CIELAB"
PALETTE: Final = "PALETTE"
CHANNELS: Final = {GREY: 1, RGB: 3, CMYK: 4, LAB: 3, PALETTE: 1}
BY_CHANNELS: Final = {1: GREY, 3: RGB, 4: CMYK}
DEVICE: Final = {
    "/DeviceGray": GREY,
    "/CalGray": GREY,
    "/DeviceRGB": RGB,
    "/CalRGB": RGB,
    "/DeviceCMYK": CMYK,
}
# What an ICC profile says it describes (bytes 16 to 20 of its header).
PROFILES: Final = {b"GRAY": GREY, b"RGB ": RGB, b"CMYK": CMYK}
PROFILE_LAB: Final = b"Lab "
PROFILE_SPACE: Final = slice(16, 20)
# `[/Indexed base hival lookup]`.
INDEXED_PARTS: Final = 4
LAB_RANGE: Final = (-100.0, 100.0, -100.0, 100.0)
LAB_ZERO: Final = 128.0
BYTE: Final = 8
WORD: Final = 16
DEPTHS: Final = (1, 2, 4, BYTE, WORD)
TOP: Final = 255
LEVELS: Final = TOP + 1
ROWS: Final = 256


@dataclass(frozen=True)
class Space:
    """How an image's samples are colours: a `kind` of TIFF, each channel's default range (0 to 1 is black to full) and the palette."""

    kind: str
    ranges: Ranges
    palette: Space | None = None
    entries: UInt8Array | None = None

    @property
    def channels(self) -> int:
        return CHANNELS[self.kind]


@dataclass(frozen=True)
class Pixels:
    """(height, width, channels) pixels of a `kind`; a palette's RGB entries; how opaque each pixel is, when the image has a mask."""

    kind: str
    values: Samples
    entries: UInt8Array | None = None
    alpha: UInt8Array | None = None


def plain(kind: str) -> Space:
    """The colours of a kind, black to full."""
    return Space(kind, ((0.0, 1.0),) * CHANNELS[kind])


def _lab_ranges(values: Sequence[float]) -> Ranges:
    """Lab's physical ranges (L of 0 to 100, a and b about zero) as shares of the byte a Lab TIFF holds."""
    light, *colours = zip(values[::2], values[1::2], strict=True)
    shares = ((low + LAB_ZERO) / TOP for pair in colours for low in pair)
    return ((light[0] / 100, light[1] / 100), (next(shares), next(shares)), (next(shares), next(shares)))


def _lab(parts: list[PdfObject | None]) -> Space:
    facts = parts[1]
    given = facts.get("/Range") if isinstance(facts, DictionaryObject) else None
    return Space(LAB, _lab_ranges((0.0, 100.0, *(float(value) for value in given or LAB_RANGE))))


def _profiled(parts: list[PdfObject | None]) -> Space:
    """An ICC colour space: what its profile says, else what its number of channels does. The profile itself is not applied."""
    profile = parts[1]
    if not isinstance(profile, StreamObject):
        raise PdfImageError("an ICC colour space without its profile")
    told = bytes(profile.get_data()[PROFILE_SPACE])
    kind = PROFILES.get(told) or BY_CHANNELS.get(int(profile.get("/N", 0)))
    if kind is None or told == PROFILE_LAB:
        raise PdfImageError(f"an ICC colour space we do not read: {told!r}")
    return plain(kind)


def _lookup(value: PdfObject | None) -> bytes:
    """A palette's entries, kept in a stream or as a string."""
    if isinstance(value, StreamObject):
        return value.get_data()
    return value.original_bytes if isinstance(value, ByteStringObject | TextStringObject) else b""


def _indexed(parts: list[PdfObject | None]) -> Space:
    """A palette: 256 entries of its base colour space, black past its end."""
    base = space_of(parts[1])
    if base.kind not in (GREY, RGB, CMYK):
        raise PdfImageError(f"a palette of a colour space we do not read: {base.kind}")
    told = _lookup(parts[INDEXED_PARTS - 1])[: LEVELS * base.channels]
    entries = numpy.frombuffer(told.ljust(LEVELS * base.channels, b"\x00"), numpy.uint8).reshape(LEVELS, base.channels)
    return Space(PALETTE, ((0.0, 1.0),), base, entries)


SPECIAL: Final[dict[str, Callable[[list[PdfObject | None]], Space]]] = {"/ICCBased": _profiled, "/Indexed": _indexed, "/Lab": _lab}


def _parts(value: PdfObject | None) -> list[PdfObject | None]:
    """A colour space's name and what follows it."""
    found = None if value is None else value.get_object()
    return [part.get_object() for part in found] if isinstance(found, ArrayObject) else [found]


def space_of(value: PdfObject | None) -> Space:
    """The colour space a `/ColorSpace` names. Printing inks (`/Separation`, `/DeviceN`) and patterns are not read."""
    parts = _parts(value)
    name = str(parts[0])
    if name in SPECIAL:
        return SPECIAL[name](parts)
    if name not in DEVICE:
        raise PdfImageError(f"a colour space we do not read: {name}")
    return plain(DEVICE[name])


def unpacked(data: UInt8Array, size: tuple[int, int], channels: int, bits: int) -> Samples:
    """(height, width, channels) samples out of rows that each start on a byte; a picture cut short is refused, never filled up."""
    width, height = size
    if bits not in DEPTHS:
        raise PdfImageError(f"samples of {bits} bits")
    row = (width * channels * bits + BYTE - 1) // BYTE
    if data.size < row * height:
        raise PdfImageError(f"{data.size} bytes of an image that takes {row * height}")
    rows = data[: row * height].reshape(height, row)
    if bits == WORD:
        return rows.view(">u2").astype(numpy.uint16).reshape(height, width, channels)
    if bits < BYTE:
        rows = _split(rows, bits)[:, : width * channels]
    return rows.reshape(height, width, channels)


def _split(rows: UInt8Array, bits: int) -> UInt8Array:
    """Each byte's samples of 1, 2 or 4 bits, the high ones first."""
    shifts = numpy.arange(BYTE - bits, -1, -bits, dtype=numpy.uint8)
    return ((rows[:, :, None] >> shifts) & numpy.uint8((1 << bits) - 1)).reshape(rows.shape[0], -1)


def _by_rows(values: Samples, into: Samples, change: Callable[[Samples], Samples]) -> Samples:
    """`change` of `values` written `into` an array a few rows at a time: no working copy of a whole scan."""
    for start in range(0, len(values), ROWS):
        into[start : start + ROWS] = change(values[start : start + ROWS])
    return into


def _table(given: tuple[float, float], bits: int) -> Samples:
    """Every sample's value once `/Decode` maps it between the two numbers `given`: a byte, or a 16-bit value of 16 bits."""
    low, high = given
    levels = 1 << bits
    top = max(TOP, levels - 1)
    shares = numpy.clip(low + numpy.arange(levels) / (levels - 1) * (high - low), 0.0, 1.0)
    return numpy.rint(shares * top).astype(numpy.uint16 if top > TOP else numpy.uint8)


def _bytes_of(samples: Samples) -> Samples:
    """16-bit colour by its high byte."""
    return _by_rows(samples, numpy.empty(samples.shape, numpy.uint8), lambda part: part >> BYTE)


def _same(ranges: Ranges, bits: int) -> bool:
    """Nothing to change: whole bytes or words, black to full."""
    return bits >= BYTE and all(given == (0.0, 1.0) for given in ranges)


def _mapped(samples: Samples, ranges: Ranges, bits: int) -> Samples:
    """The samples as bytes (16-bit grey: as 16-bit values) after their ranges; as they are when nothing changes."""
    if bits == WORD and len(ranges) > 1:
        return _mapped(_bytes_of(samples), ranges, BYTE)
    if _same(ranges, bits):
        return samples
    return _looked_up(samples, [_table(given, bits) for given in ranges], bits < BYTE)


def _looked_up(samples: Samples, tables: list[Samples], in_place: bool) -> Samples:
    """Each channel through its table; samples just unpacked from under a byte are changed where they stand."""
    into = samples if in_place else numpy.empty(samples.shape, tables[0].dtype)
    return _by_rows(samples, into, lambda part: numpy.stack([table[part[:, :, at]] for at, table in enumerate(tables)], axis=2))


def _decode(space: Space, given: Sequence[float]) -> Ranges:
    """The image's own `/Decode`, else the colour space's ranges; one of another length says nothing."""
    if len(given) != 2 * space.channels:
        return space.ranges
    return _lab_ranges(given) if space.kind == LAB else tuple(zip(given[::2], given[1::2], strict=True))


def coloured(samples: Samples, bits: int, space: Space, decode: Sequence[float]) -> Pixels:
    """Samples as pixels. A palette's `/Decode` is left alone (it would map the indices)."""
    if space.palette is None or space.entries is None:
        return Pixels(space.kind, _mapped(samples, _decode(space, decode), bits))
    if bits > BYTE:
        raise PdfImageError("a palette of 16-bit indices")
    entries = space.entries
    if space.palette.kind == CMYK:
        into = numpy.empty((*samples.shape[:2], CHANNELS[CMYK]), numpy.uint8)
        return Pixels(CMYK, _by_rows(samples, into, lambda part: entries[part[:, :, 0]]))
    return Pixels(PALETTE, samples, numpy.repeat(entries, CHANNELS[RGB] // space.palette.channels, axis=1))


def _from_cmyk(part: Samples) -> Samples:
    """Plain subtraction, as image programs convert without a profile: what the inks leave of the white."""
    left = TOP - part[:, :, 3:].astype(numpy.uint16)
    taken = part[:, :, :3] * left + LEVELS // 2
    paper: Samples = left - ((taken >> BYTE) + taken >> BYTE)
    return paper


def high_byte(values: Samples) -> Samples:
    """16-bit grey as bytes; bytes as they are."""
    return (values >> BYTE).astype(numpy.uint8) if values.dtype == numpy.uint16 else values


def _to_rgb(pixels: Pixels) -> Callable[[Samples], Samples]:
    entries = pixels.entries
    if entries is not None:
        return lambda part: entries[part[:, :, 0]]
    return _from_cmyk if pixels.kind == CMYK else high_byte


def as_rgb(pixels: Pixels) -> UInt8Array:
    """(height, width, 3) bytes of any pixels; the mask is not applied."""
    if pixels.kind == RGB:
        return numpy.asarray(pixels.values, numpy.uint8)
    if pixels.kind == LAB:
        return numpy.asarray(cv2.cvtColor(pixels.values, cv2.COLOR_LAB2RGB), numpy.uint8)
    into = numpy.empty((*pixels.values.shape[:2], CHANNELS[RGB]), numpy.uint8)
    return _by_rows(pixels.values, into, _to_rgb(pixels))


def masked(pixels: Pixels, alpha: UInt8Array) -> Pixels:
    """The pixels with how opaque each one is (resampled to their size); a mask goes with grey and RGB only."""
    height, width = pixels.values.shape[:2]
    if alpha.shape != (height, width):
        smaller = alpha.shape[0] > height
        alpha = numpy.asarray(cv2.resize(alpha, (width, height), interpolation=cv2.INTER_AREA if smaller else cv2.INTER_CUBIC), numpy.uint8)
    if pixels.kind == GREY:
        return replace(pixels, values=high_byte(pixels.values), alpha=alpha)
    return Pixels(RGB, as_rgb(pixels), alpha=alpha)


def _as_written(pixels: Pixels) -> Samples:
    """The samples a TIFF of the pixels' kind holds: a Lab one's a and b are signed, and the mask is its last channel."""
    values = pixels.values
    if pixels.kind == LAB:
        values = values ^ numpy.array([0, LAB_ZERO, LAB_ZERO], numpy.uint8)
    return values if pixels.alpha is None else numpy.dstack((values, pixels.alpha))


def _colour_table(entries: UInt8Array) -> gdal.ColorTable:
    table = gdal.ColorTable()
    for index, (red, green, blue) in enumerate(entries.tolist()):
        table.SetColorEntry(index, (red, green, blue, TOP))
    return table


def write_tiff(path: Path, pixels: Pixels) -> Path:
    """The pixels as a TIFF of their own kind."""
    values = _as_written(pixels)
    height, width, bands = values.shape
    options = [*GTIFF_OPTIONS, f"PHOTOMETRIC={pixels.kind}", *([] if pixels.alpha is None else ["ALPHA=NON-PREMULTIPLIED"])]
    kind = gdal.GDT_UInt16 if values.dtype == numpy.uint16 else gdal.GDT_Byte
    dataset = driver_of("GTiff").Create(str(path), width, height, bands, kind, options)
    if pixels.entries is not None:
        dataset.GetRasterBand(1).SetColorTable(_colour_table(pixels.entries))
    dataset.WriteArray(values if bands > 1 else values[:, :, 0], interleave="pixel")
    dataset.Close()
    return path
