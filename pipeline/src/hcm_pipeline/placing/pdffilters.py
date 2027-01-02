"""The filters that only pack an image's bytes, undone (docs/research/M20-import-local.md §3, *PDFs*): Flate, LZW, run lengths, the two
text forms, and the predictors.

Each stops at the number of bytes the image can use: a file of 10 KB can unpack to gigabytes. What a file lacks is never made up, with one
exception, as qpdf did: a predictor's last row that is cut short is filled with zeros, which for most rows is the row above it.
"""

import binascii
import zlib
from collections.abc import Callable
from dataclasses import dataclass
from functools import cache
from typing import Final

import numpy
from numpy.typing import NDArray
from pypdf.generic import DictionaryObject, NameObject, NumberObject

from hcm_pipeline.placing import pdfium
from hcm_pipeline.placing.pdfium import UInt8Array
from hcm_pipeline.placing.pdfvalues import PdfImageError, number_in

Data = bytes | bytearray

FLATE: Final = "/FlateDecode"
LZW: Final = "/LZWDecode"
# How much of a stream is unpacked at a time, and how many bytes of rows are put through a predictor at a time.
PIECE: Final = 1 << 16
ROWS_BYTES: Final = 1 << 24
# A Flate stream's first two bytes: the method (8) in the low half of the first one, and a number that 31 divides.
DEFLATED: Final = 8
LOW_HALF: Final = 0x0F
CHECKED: Final = 31
# White space in the two text forms.
WHITE: Final = b"\x00\t\n\x0b\x0c\r "
# ASCII85: five digits from `!` up make four bytes; `z` stands for five zeros, and a short last group is filled with the top digit.
DIGITS: Final = 5
TOP_DIGIT: Final = 84
DIGIT_VALUES: Final = numpy.array([85**4, 85**3, 85**2, 85, 1], numpy.uint64)
# A run length's sign that the data ends; above it a byte repeated, under it bytes as they are.
RUNS_END: Final = 128
# LZW: two codes that are no text, and the most codes that follow a cleared table before it is full.
LZW_CLEAR: Final = 256
LZW_END: Final = 257
LZW_CODES: Final = 3840
# A few codes are looked at first: some writers clear the table long before it is full, and a hostile file all the time.
LZW_LOOKS: Final = (64, LZW_CODES)
LZW_SHORTEST: Final = 9
# How many bytes after the one it starts in a code may reach into.
LZW_REACH: Final = 2
LZW_WIDER_AT: Final = (254, 766, 1790)
LZW_TABLE: Final = [*(bytes([value]) for value in range(LZW_CLEAR)), b"", b""]

BYTE: Final = 8
WORD: Final = 16
DEPTHS: Final = (1, 2, 4, BYTE, WORD)
# `/Predictor 2`: each sample is stored as its difference from the one to its left; from 10 on, each row by one of PNG's five ways.
TIFF_PREDICTOR: Final = 2
PNG_PREDICTOR: Final = 10
NO_PREDICTOR: Final = (0, 1, *range(TIFF_PREDICTOR + 1, PNG_PREDICTOR))


def _deflated(data: Data) -> None:
    if int.from_bytes(data[:2]) % CHECKED or data[0] & LOW_HALF != DEFLATED:
        raise PdfImageError("a Flate stream that does not start as one")


def _flate(data: Data, _parms: DictionaryObject, most: int) -> bytearray:
    """The bytes up to where the stream ends or is damaged. Its checksum is not looked at, as viewers do not either."""
    _deflated(data)
    out, engine = bytearray(), zlib.decompressobj(-zlib.MAX_WBITS)
    for start in range(2, len(data), PIECE):
        if len(out) >= most:
            break
        try:
            out += engine.decompress(data[start : start + PIECE], most - len(out))
        except zlib.error:
            break
    return out


def _run_lengths(data: Data, _parms: DictionaryObject, most: int) -> bytearray:
    out, at = bytearray(), 0
    while at < len(data) and data[at] != RUNS_END and len(out) < most:
        length = data[at]
        if length < RUNS_END:
            out += data[at + 1 : at + length + 2]
            at += length + 2
        else:
            out += data[at + 1 : at + 2] * (RUNS_END * 2 + 1 - length)
            at += 2
    return out


def _text(data: Data, end: bytes, most: int) -> bytes:
    """The digits of a text form up to its `end` sign, `most` of them at most."""
    return bytes(data).split(end, 1)[0].translate(None, WHITE)[:most]


def _hexadecimal(data: Data, _parms: DictionaryObject, most: int) -> bytearray:
    digits = _text(data, b">", 2 * most)
    return bytearray(binascii.unhexlify(digits + b"0" * (len(digits) % 2)))


def _ascii85(data: Data, _parms: DictionaryObject, most: int) -> bytearray:
    longest = (most + 3) // 4 * DIGITS
    digits = _text(data, b"~", longest).replace(b"z", b"!" * DIGITS)[:longest]
    missing = -len(digits) % DIGITS
    values = numpy.frombuffer(digits + bytes([TOP_DIGIT + ord("!")]) * missing, numpy.uint8) - numpy.uint8(ord("!"))
    if values.max(initial=0) > TOP_DIGIT:
        raise PdfImageError("an ASCII85 stream with other signs in it")
    out = bytearray()
    for start in range(0, len(values), DIGITS * PIECE):
        out += (values[start : start + DIGITS * PIECE].reshape(-1, DIGITS) @ DIGIT_VALUES).astype(">u4").tobytes()
    return out[: len(out) - missing]


@cache
def _lzw_places(early: int) -> tuple[NDArray[numpy.int64], NDArray[numpy.int64]]:
    """How wide each code after a cleared table is, and how many bits lie before it: the count alone says, whatever the codes are."""
    added = numpy.maximum(numpy.arange(LZW_CODES) - 1, 0) + early
    widths = LZW_SHORTEST + numpy.searchsorted(numpy.array(LZW_WIDER_AT), added, "right")
    return widths, numpy.cumsum(widths) - widths


def _lzw_read(data: UInt8Array, at: int, places: NDArray[numpy.int64], widths: NDArray[numpy.int64]) -> NDArray[numpy.int64]:
    """The codes of `data` that start `places` bits after `at`, as many as it still holds whole."""
    here = int(numpy.searchsorted(places + widths, (len(data) - LZW_REACH) * BYTE - at, "right"))
    bits = at + places[:here]
    byte = bits // BYTE
    # Each byte with the two after it: a code of at most 12 bits lies within.
    three = data[byte].astype(numpy.int64) << WORD | data[byte + 1].astype(numpy.int64) << BYTE | data[byte + 2]
    codes: NDArray[numpy.int64] = (three >> (WORD + BYTE - bits % BYTE - widths[:here])) & ((1 << widths[:here]) - 1)
    return codes


def _lzw_codes(data: UInt8Array, at: int, early: int) -> tuple[list[int], int, int]:
    """The codes of `data` (`LZW_REACH` more bytes follow its last one) from bit `at` up to the next that clears the table or ends the
    data, that one (the end when the data stops), and where the next table's codes start."""
    widths, places = _lzw_places(early)
    for count in LZW_LOOKS:
        codes = _lzw_read(data, at, places[:count], widths[:count])
        signs = numpy.flatnonzero((codes == LZW_CLEAR) | (codes == LZW_END))
        if signs.size:
            first = int(signs[0])
            return codes[:first].tolist(), int(codes[first]), at + int(places[first] + widths[first])
        if len(codes) < count:
            return codes.tolist(), LZW_END, at
    raise PdfImageError("an LZW stream whose table is full")


def _lzw_text(codes: list[int]) -> bytes:
    """What the codes after a cleared table stand for."""
    table, before, found = LZW_TABLE.copy(), b"", []
    for code in codes:
        text = before + before[:1] if code == len(table) else table[code]
        if before:
            table.append(before + text[:1])
        found.append(text)
        before = text
    return b"".join(found)


def _lzw(data: Data, parms: DictionaryObject, most: int) -> bytearray:
    early = min(max(number_in(parms, "/EarlyChange", 1), 0), 1)
    followed = numpy.frombuffer(bytes(data) + bytes(LZW_REACH), numpy.uint8)
    out, at, sign = bytearray(), 0, LZW_CLEAR
    while sign == LZW_CLEAR and len(out) < most:
        codes, sign, at = _lzw_codes(followed, at, early)
        out += _lzw_text(codes)
    return out


UNDO: Final[dict[str, Callable[[Data, DictionaryObject, int], bytearray]]] = {
    FLATE: _flate,
    LZW: _lzw,
    "/ASCII85Decode": _ascii85,
    "/ASCIIHexDecode": _hexadecimal,
    "/RunLengthDecode": _run_lengths,
}


@dataclass(frozen=True)
class _Rows:
    """How a predictor sees the data: rows of `columns` pixels."""

    predictor: int
    colours: int
    bits: int
    columns: int

    @property
    def length(self) -> int:
        """A row's bytes."""
        return (self.colours * self.bits * self.columns + BYTE - 1) // BYTE

    def sound(self, most: int) -> bool:
        """Rows an image of `most` bytes may have."""
        return self.bits in DEPTHS and self.colours > 0 and 0 < self.length <= most + PIECE

    @property
    def stored(self) -> int:
        """A row's bytes as they are stored: PNG puts its way in front of each."""
        return self.length + (self.predictor >= PNG_PREDICTOR)


def _rows_of(name: str, parms: DictionaryObject, most: int) -> _Rows | None:
    """The predictor of a Flate or LZW stream; None without one."""
    predictor = number_in(parms, "/Predictor", 1)
    if name not in (FLATE, LZW) or predictor in NO_PREDICTOR:
        return None
    colours, bits, columns = (number_in(parms, key, given) for key, given in (("/Colors", 1), ("/BitsPerComponent", 8), ("/Columns", 1)))
    rows = _Rows(predictor, colours, bits, columns)
    if not rows.sound(most):
        raise PdfImageError(f"a predictor of {rows.columns} pixels of {rows.colours} x {rows.bits} bits")
    return rows


def split(rows: UInt8Array, bits: int) -> UInt8Array:
    """Each byte's samples of 1, 2 or 4 bits, the high ones first."""
    shifts = numpy.arange(BYTE - bits, -1, -bits, dtype=numpy.uint8)
    return ((rows[:, :, None] >> shifts) & numpy.uint8((1 << bits) - 1)).reshape(rows.shape[0], -1)


def _joined(samples: UInt8Array, bits: int) -> UInt8Array:
    """Samples of 1, 2 or 4 bits back in bytes, each row filled up to a whole one."""
    each = BYTE // bits
    filled = numpy.pad(samples, ((0, 0), (0, -samples.shape[1] % each))).reshape(len(samples), -1, each)
    joined: UInt8Array = numpy.bitwise_or.reduce(filled << numpy.arange(BYTE - bits, -1, -bits, dtype=numpy.uint8), axis=2)
    return joined


def _summed(part: UInt8Array, rows: _Rows) -> UInt8Array:
    """Rows of differences as the samples they make (TIFF's predictor)."""
    count = rows.colours * rows.columns
    if rows.bits == WORD:
        words = part.view(">u2").reshape(len(part), rows.columns, rows.colours)
        return numpy.cumsum(words, axis=1, dtype=numpy.uint16).astype(">u2").reshape(len(part), -1).view(numpy.uint8)
    samples = part if rows.bits == BYTE else split(part, rows.bits)[:, :count]
    summed = numpy.cumsum(samples.reshape(len(part), rows.columns, rows.colours), axis=1, dtype=numpy.uint8).reshape(len(part), -1)
    return summed if rows.bits == BYTE else _joined(summed & numpy.uint8((1 << rows.bits) - 1), rows.bits)


def _unfiltered(part: UInt8Array, above: UInt8Array, rows: _Rows) -> UInt8Array:
    """Rows stored PNG's way as they were, below the row `above`. It goes in front of them, as a row stored plain."""
    facts = {"/Predictor": rows.predictor, "/Colors": rows.colours, "/BitsPerComponent": rows.bits, "/Columns": rows.columns}
    parms = DictionaryObject({NameObject(key): NumberObject(value) for key, value in facts.items()})
    data = zlib.compress(b"".join((b"\x00", above.tobytes(), part.tobytes())), 0)
    found = pdfium.undone((FLATE, parms), data, (len(part) + 1) * rows.length)
    return found.reshape(-1, rows.length)[1:]


def _predicted(data: bytearray, rows: _Rows) -> UInt8Array:
    """The data with its predictor undone, in its own place: a row is never longer than it was stored."""
    data.extend(bytes(-len(data) % rows.stored))
    whole = numpy.frombuffer(data, numpy.uint8)
    stored = whole.reshape(-1, rows.stored)
    above, end = numpy.zeros(rows.length, numpy.uint8), 0
    step = max(1, ROWS_BYTES // rows.stored)
    for start in range(0, len(stored), step):
        part = stored[start : start + step]
        found = _summed(part, rows) if rows.predictor == TIFF_PREDICTOR else _unfiltered(part, above, rows)
        above = found[-1].copy()
        whole[end : end + found.size] = found.reshape(-1)
        end += found.size
    return whole[:end]


def undone(name: str, parms: DictionaryObject, data: Data, most: int) -> UInt8Array:
    """`data` with the filter `name` undone: the first `most` bytes at most (and the rest of a predictor's row)."""
    rows = _rows_of(name, parms, most)
    wanted = most if rows is None else -(-most // rows.length) * rows.stored
    try:
        found = UNDO[name](data, parms, wanted)
    except (LookupError, binascii.Error) as error:
        raise PdfImageError(f"a {name} stream that is damaged: {error}") from error
    # What ran a little over: the last piece of an LZW table or a run.
    del found[max(wanted, 0) :]
    return numpy.frombuffer(found, numpy.uint8) if rows is None else _predicted(found, rows)
