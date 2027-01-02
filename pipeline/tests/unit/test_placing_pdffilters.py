"""The filters that only pack an image's bytes, undone to the last byte and never past what was asked for (docs/research/M20-import-local.md
§3, *PDFs*)."""

import zlib
from base64 import a85encode

import numpy
import pytest
from hcm_pipeline.placing import pdffilters, pdfium
from hcm_pipeline.placing.pdffilters import undone
from hcm_pipeline.placing.pdfvalues import PdfImageError
from pypdf.generic import DictionaryObject

from tests.unit.pdf_support import RNG, Value, value_of

FLATE, LZW, RUNS = "/FlateDecode", "/LZWDecode", "/RunLengthDecode"
HEX, ASCII85 = "/ASCIIHexDecode", "/ASCII85Decode"
MANY = 10_000_000


def parms(**values: Value) -> DictionaryObject:
    found = value_of({f"/{key}": value for key, value in values.items()})
    assert isinstance(found, DictionaryObject)
    return found


def noise(count: int, top: int = 256) -> bytes:
    return RNG.integers(0, top, count, numpy.uint8).tobytes()


class _Packer:
    """A writer of LZW codes, its table one entry ahead of the reader's."""

    def __init__(self, early: int) -> None:
        self.early = early
        # A bit in front, so that the zeros after it count.
        self.bits = 1
        self.clear()

    def clear(self) -> None:
        self.table = {bytes([value]): value for value in range(256)}
        self.size = 258

    def add(self, text: bytes) -> None:
        self.table[text] = self.size
        self.size += 1

    def put(self, code: int) -> None:
        width = 9 + sum(self.size - 1 + self.early >= edge for edge in (512, 1024, 2048))
        self.bits = self.bits << min(width, 12) | code

    def packed(self) -> bytes:
        count = self.bits.bit_length() - 1
        return ((self.bits ^ 1 << count) << -count % 8).to_bytes((count + 7) // 8)


def lzw(data: bytes, early: int = 1, clears: bool = True) -> bytes:
    """`data` packed as LZW: the table cleared when it is full, unless `clears` is false."""
    writer, text = _Packer(early), b""
    for byte in data:
        longer = text + bytes([byte])
        if longer in writer.table:
            text = longer
            continue
        writer.put(writer.table[text])
        text = bytes([byte])
        if writer.size == 4096 and clears:
            writer.put(256)
            writer.clear()
        else:
            writer.add(longer)
    writer.put(writer.table[text])
    writer.add(text)
    writer.put(257)
    return writer.packed()


@pytest.mark.parametrize("early", [0, 1])
@pytest.mark.parametrize("top", [2, 256])
def test_happy_path_lzw_is_undone_through_every_width_of_code_and_a_full_table(early: int, top: int) -> None:
    data = noise(30_000, top)

    found = undone(LZW, parms(EarlyChange=early), lzw(data, early), MANY)

    assert found.tobytes() == data


def test_happy_path_lzw_that_stops_without_its_end_gives_what_it_has() -> None:
    data = noise(3000)

    found = undone(LZW, parms(), lzw(data)[:-40], MANY).tobytes()

    assert len(found) > 2900
    assert data.startswith(found)


def test_bad_path_lzw_that_never_clears_its_full_table_or_names_what_is_not_in_it_is_refused() -> None:
    with pytest.raises(PdfImageError, match="full"):
        undone(LZW, parms(), lzw(noise(9000), clears=False), MANY)
    # A cleared table, one letter, then the code 400.
    with pytest.raises(PdfImageError, match="damaged"):
        undone(LZW, parms(), ((256 << 18 | 65 << 9 | 400) << 5).to_bytes(4), MANY)


def test_happy_path_run_lengths_over_20_mb_are_undone() -> None:
    """Scenarios: S-P20-HAPPY-PDF-LARGE"""
    # PDFium stops undoing them there and hands the packed bytes back.
    literal = noise(128)
    packed = (b"\x7f" + literal + b"\x81\x07") * 90_000 + b"\x80 what follows is no data"

    found = undone(RUNS, parms(), packed, 30_000_000)

    assert found.size == 90_000 * 256
    assert (found.reshape(-1, 256) == numpy.frombuffer(literal + b"\x07" * 128, numpy.uint8)).all()


def test_happy_path_the_text_forms_are_read_with_white_space_a_short_end_and_zeros() -> None:
    for data in (noise(1001), bytes(40) + noise(7), noise(4), b""):
        digits = a85encode(data, wrapcol=60)
        assert undone(ASCII85, parms(), digits + b"~>", MANY).tobytes() == data
        assert undone(ASCII85, parms(), digits, MANY).tobytes() == data
        assert undone(HEX, parms(), data.hex(" ").encode() + b"> rest", MANY).tobytes() == data
    assert undone(HEX, parms(), b"12 3", MANY).tobytes() == b"\x12\x30"


@pytest.mark.parametrize(("name", "data"), [(HEX, b"12 xy>"), (ASCII85, b"abcd\x80~>"), (FLATE, b"\x00\x00"), (FLATE, b"")])
def test_bad_path_data_that_is_not_what_it_says_is_refused(name: str, data: bytes) -> None:
    with pytest.raises(PdfImageError):
        undone(name, parms(), data, MANY)


def test_bad_path_a_filter_never_gives_more_than_was_asked_for() -> None:
    """Scenarios: S-P20-BAD-PDF-BOMB"""
    zeros = bytes(50_000_000)
    packed = {
        FLATE: zlib.compress(zeros),
        RUNS: b"\x81\x00" * 400_000,
        HEX: b"00" * 5000,
        ASCII85: b"z" * 5000,
        LZW: lzw(bytes(200_000)),
    }

    assert {name: undone(name, parms(), data, 10).size for name, data in packed.items()} == dict.fromkeys(packed, 10)


def test_happy_path_a_damaged_flate_stream_gives_what_comes_before_the_damage() -> None:
    data = noise(400_000)
    packed = bytearray(zlib.compress(data, 0))
    packed[300_000:] = b"\xff" * (len(packed) - 300_000)

    found = undone(FLATE, parms(), bytes(packed), MANY).tobytes()

    assert len(found) > 200_000
    assert found[:200_000] == data[:200_000]


def png_rows(rows: numpy.ndarray, step: int) -> bytes:
    """Rows stored PNG's way, each by another of its five ways in turn; `step` bytes lie between a byte and the one it is compared to."""
    wide = rows.astype(numpy.int64)
    left = numpy.pad(wide, ((0, 0), (step, 0)))[:, :-step]
    above = numpy.pad(wide, ((1, 0), (0, 0)))[:-1]
    corner = numpy.pad(above, ((0, 0), (step, 0)))[:, :-step]
    near = [numpy.abs(above - corner), numpy.abs(left - corner), numpy.abs(left + above - 2 * corner)]
    paeth = numpy.where((near[0] <= near[1]) & (near[0] <= near[2]), left, numpy.where(near[1] <= near[2], above, corner))
    ways = numpy.stack([numpy.zeros_like(wide), left, above, (left + above) // 2, paeth])
    way = numpy.arange(len(rows)) % 5
    stored: numpy.ndarray = (wide - ways[way, numpy.arange(len(rows))]) % 256
    return bytes(numpy.insert(stored, 0, way, axis=1).astype(numpy.uint8))


@pytest.mark.parametrize("name", [FLATE, LZW])
@pytest.mark.parametrize("colours", [1, 3])
def test_happy_path_png_rows_are_undone_a_few_at_a_time(monkeypatch: pytest.MonkeyPatch, name: str, colours: int) -> None:
    monkeypatch.setattr(pdffilters, "ROWS_BYTES", 7 * 31 * colours + 10)
    rows = numpy.frombuffer(noise(50 * 31 * colours), numpy.uint8).reshape(50, -1)
    stored = png_rows(rows, colours)
    data = zlib.compress(stored) if name == FLATE else lzw(stored)

    whole = undone(name, parms(Predictor=15, Colors=colours, Columns=31), data, MANY)
    part = undone(name, parms(Predictor=15, Colors=colours, Columns=31), data, 2 * 31 * colours - 5)

    assert whole.tobytes() == rows.tobytes()
    assert part.tobytes() == rows[:2].tobytes()


@pytest.mark.parametrize("lost", [1, 5, 31])
def test_happy_path_a_last_row_cut_short_is_filled_from_the_row_above(lost: int) -> None:
    """Scenarios: S-P20-HAPPY-PDF-DAMAGED"""
    rows = numpy.frombuffer(noise(40 * 31), numpy.uint8).reshape(40, 31)
    stored = numpy.insert(numpy.diff(rows, axis=0, prepend=numpy.uint8(0)), 0, 2, axis=1).tobytes()

    found = undone(FLATE, parms(Predictor=12, Columns=31), zlib.compress(stored[:-lost]), MANY).reshape(-1, 31)

    assert (found[:-1] == rows[:-1]).all()
    assert (found[-1, :-lost] == rows[-1, :-lost]).all()
    assert (found[-1, -lost:] == rows[-2, -lost:]).all()


def test_bad_path_a_predictor_that_makes_no_sense_or_that_pdfium_gives_up_on_is_refused() -> None:
    data = zlib.compress(bytes(500))
    for facts in ({"Columns": 0}, {"Columns": 10**12}, {"Colors": -3, "Columns": -3}, {"BitsPerComponent": 5}):
        with pytest.raises(PdfImageError, match="predictor"):
            undone(FLATE, parms(Predictor=15, **facts), data, 400)
    with pytest.raises(PdfImageError, match="not 501"):
        pdfium.undone((FLATE, parms()), data, 501)
    assert undone(FLATE, parms(Predictor=1, Columns=0), data, 400).size == 400
