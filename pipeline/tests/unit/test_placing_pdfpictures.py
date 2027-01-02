"""The pictures a PDF stores in an encoding of their own, taken out as they are or decoded (docs/research/M20-import-local.md §3, *PDFs*):
JPEG in grey, RGB and inks, JPEG 2000, fax pictures and JBIG2."""

import struct
import zlib
from pathlib import Path

import cv2
import numpy
import pytest
from hcm_pipeline.placing import pdfimage, pdfpixels
from hcm_pipeline.placing.pdfimage import PdfImage, Stored
from hcm_pipeline.placing.pdfstream import PdfImageError
from hcm_pipeline.raster import gdal

from tests.unit.pdf_support import HEIGHT, SIZE, WIDTH, Value, decoded, image, read, samples, stored, stream, tiff_strip


def saved(picture: Stored, folder: Path) -> Path:
    path = folder / f"picture{picture.suffix}"
    path.write_bytes(b"".join(bytes(part) for part in picture.parts))
    return path


def drawing() -> numpy.ndarray:
    """A line drawing in 0 (ink) and 1 (paper)."""
    paper = numpy.ones((HEIGHT, WIDTH), numpy.uint8)
    paper[5:20, 3:30] = 0
    paper[:, 18] ^= 1
    return paper


@pytest.mark.parametrize(
    ("extra", "parms", "ink"),
    [
        ({}, {}, 0),
        ({"/Decode": [1, 0]}, {}, 255),
        ({}, {"/BlackIs1": True}, 255),
        ({"/Decode": [1, 0]}, {"/BlackIs1": True}, 0),
        ({"/ColorSpace": ["/Indexed", "/DeviceRGB", 1, b"\xff\xff\xff\x00\x00\x00"]}, {}, 255),
        ({"/ColorSpace": ["/Separation", "/Black", "/DeviceCMYK"]}, {}, 0),
    ],
    ids=["plain", "decode", "black-is-1", "both", "palette", "ink"],
)
@pytest.mark.parametrize("coding", [("CCITTFAX4", -1), ("CCITTFAX3", 0)])
def test_happy_path_a_fax_picture_is_taken_out_behind_a_tiff_header(
    tmp_path: Path, extra: dict[str, Value], parms: dict[str, Value], ink: int, coding: tuple[str, int]
) -> None:
    compression, way = coding
    data = tiff_strip(tmp_path / "fax.tif", 1 - drawing(), compression)
    facts: dict[str, Value] = {"/ColorSpace": "/DeviceGray", "/Filter": "/CCITTFaxDecode", "/BitsPerComponent": 1, **extra}
    facts["/DecodeParms"] = {"/K": way, "/Columns": WIDTH, "/Rows": HEIGHT, **parms}

    picture = stored(image(data, SIZE, facts))

    assert picture.suffix == ".tif"
    assert bytes(picture.parts[1]) == data
    shown = numpy.where(drawing() == 0, ink, 255 - ink)
    assert (read(saved(picture, tmp_path)) == shown).all()
    assert (PdfImage(image(data, SIZE, facts)).rgb()[:, :, 0] == shown).all()


def test_happy_path_a_fax_picture_coded_by_rows_in_two_directions_says_so_in_its_header() -> None:
    parms: dict[str, Value] = {"/K": 4, "/Columns": WIDTH}
    facts: dict[str, Value] = {"/ColorSpace": "/DeviceGray", "/Filter": "/CCITTFaxDecode", "/BitsPerComponent": 1, "/DecodeParms": parms}

    header = bytes(stored(image(b"\x00" * 8, SIZE, facts)).parts[0])

    assert struct.pack("<HHLL", 292, 4, 1, 1) in header
    assert struct.pack("<HHLL", 273, 4, 1, len(header)) in header


def test_happy_path_a_fax_picture_no_tiff_can_hold_is_decoded(tmp_path: Path) -> None:
    data = tiff_strip(tmp_path / "fax.tif", 1 - drawing(), "CCITTFAX4")
    facts: dict[str, Value] = {
        "/Filter": "/CCITTFaxDecode",
        "/BitsPerComponent": 1,
        "/DecodeParms": {"/K": -1, "/Columns": WIDTH, "/Rows": HEIGHT},
    }
    palette: Value = ["/Indexed", "/DeviceRGB", 1, b"\x10\x20\x30\xe0\xd0\xc0"]

    coloured = decoded(image(data, SIZE, {**facts, "/ColorSpace": palette}))
    aligned: dict[str, Value] = {
        **facts,
        "/ColorSpace": "/DeviceGray",
        "/DecodeParms": {"/K": -1, "/Columns": 32, "/Rows": 1, "/EncodedByteAlign": True},
    }
    # One white row of a T.6 picture: a single bit, then the rest of its byte.
    white = decoded(image(b"\x80", (32, 1), aligned))

    assert (pdfpixels.as_rgb(coloured)[7, 7] == [16, 32, 48]).all()
    assert (pdfpixels.as_rgb(coloured)[0, 0] == [224, 208, 192]).all()
    assert (white.values == 255).all()


@pytest.mark.parametrize(("flags", "shade"), [(0, 255), (4, 0)], ids=["paper", "ink"])
def test_happy_path_a_jbig2_picture_is_decoded_with_what_it_shares(flags: int, shade: int) -> None:
    # A JBIG2 page of one shade: the page segment alone, its default pixel in `flags`.
    page = struct.pack(">LBBBL", 0, 0x30, 0, 1, 19) + struct.pack(">LLLLBH", WIDTH, HEIGHT, 0, 0, flags, 0)
    shared: dict[str, Value] = {"/JBIG2Globals": stream(b"")}
    facts: dict[str, Value] = {"/ColorSpace": "/DeviceGray", "/BitsPerComponent": 1, "/Filter": "/JBIG2Decode", "/DecodeParms": shared}

    pixels = decoded(image(page, SIZE, facts))

    assert pixels.values.shape == (HEIGHT, WIDTH, 1)
    assert (pixels.values == shade).all()


def jpeg(colour: tuple[int, ...]) -> bytes:
    """A JPEG of one colour: grey, blue-green-red, or four inks as they are stored."""
    pixels = numpy.full((HEIGHT, WIDTH, len(colour)), colour, numpy.uint8)
    if len(colour) < 4:
        return cv2.imencode(".jpg", pixels)[1].tobytes()
    name = "/vsimem/inks"
    memory, driver = gdal.GetDriverByName("MEM"), gdal.GetDriverByName("JPEG")
    assert memory is not None
    assert driver is not None
    source = memory.Create("", WIDTH, HEIGHT, 4, gdal.GDT_Byte)
    source.WriteArray(pixels, interleave="pixel")
    driver.CreateCopy(name, source).Close()
    with gdal.VSIFile(name, "rb") as handle:
        data = handle.read()
    gdal.Unlink(name)
    return data


def test_happy_path_a_jpeg_is_taken_out_byte_for_byte_when_the_file_alone_shows_the_same() -> None:
    grey, colour, inks = jpeg((90,)), jpeg((30, 120, 200)), jpeg((10, 60, 120, 40))
    facts: dict[str, Value] = {"/BitsPerComponent": 8, "/Filter": "/DCTDecode"}
    ways: list[tuple[bytes, dict[str, Value]]] = [
        (grey, {"/ColorSpace": "/DeviceGray", "/Decode": [0, 1]}),
        (colour, {"/ColorSpace": "/DeviceRGB", "/DecodeParms": {"/ColorTransform": 1}}),
        (inks, {"/ColorSpace": "/DeviceCMYK", "/Decode": [1, 0] * 4}),
    ]
    for data, extra in ways:
        assert stored(image(data, SIZE, {**facts, **extra})).suffix == ".jpg"
        assert bytes(stored(image(data, SIZE, {**facts, **extra})).parts[0]) == data
    wrapped = image(zlib.compress(colour), SIZE, {"/ColorSpace": "/DeviceRGB", "/Filter": ["/FlateDecode", "/DCT"]})
    assert bytes(stored(wrapped).parts[0]) == colour


def test_happy_path_a_jpeg_the_pdf_shows_otherwise_is_decoded() -> None:
    colour, inks = jpeg((30, 120, 200)), jpeg((10, 60, 120, 40))
    facts: dict[str, Value] = {"/BitsPerComponent": 8, "/Filter": "/DCTDecode"}

    turned = decoded(image(colour, SIZE, {**facts, "/ColorSpace": "/DeviceRGB", "/Decode": [1, 0] * 3}))
    other = decoded(image(colour, SIZE, {**facts, "/ColorSpace": "/DeviceRGB", "/DecodeParms": {"/ColorTransform": 0}}))
    plain = decoded(image(inks, SIZE, {**facts, "/ColorSpace": "/DeviceCMYK", "/DecodeParms": {"/ColorTransform": 1}}))

    assert numpy.abs(turned.values[9, 9].astype(int) - [55, 135, 225]).max() <= 2
    assert numpy.abs(other.values[9, 9].astype(int) - [200, 120, 30]).max() <= 2
    assert plain.kind == "CMYK"
    assert numpy.abs(plain.values[9, 9].astype(int) - [10, 60, 120, 40]).max() <= 2


def test_happy_path_a_jpeg_of_inks_coded_as_brightness_and_colour_gives_its_inks() -> None:
    # The same bytes, the Adobe marker's last one saying YCCK: brightness 97, colour differences 99 and 116, black 126.
    data = bytearray(jpeg((97, 99, 116, 126)))
    at = data.find(b"Adobe")
    marker = b"\xff\xee\x00\x0eAdobe\x00\x64\x00\x00\x00\x00\x02"
    coded = bytes(data[:2] + marker + data[2:]) if at < 0 else bytes(data[: at + 11] + b"\x02" + data[at + 12 :])

    pixels = decoded(image(coded, SIZE, {"/ColorSpace": "/DeviceCMYK", "/Filter": "/DCTDecode", "/DecodeParms": {"/ColorTransform": 1}}))

    assert numpy.abs(pixels.values[9, 9].astype(int) - [175, 139, 209, 126]).max() <= 2


def test_happy_path_a_jpeg_2000_is_taken_out_as_it_is_and_drawn_at_8_bits() -> None:
    values = samples(1, 16).astype(numpy.uint16)
    deep = cv2.imencode(".jp2", values, [cv2.IMWRITE_JPEG2000_COMPRESSION_X1000, 1000])[1].tobytes()
    colour = cv2.imencode(".jp2", numpy.full((HEIGHT, WIDTH, 3), (30, 120, 200), numpy.uint8))[1].tobytes()
    facts: dict[str, Value] = {"/Filter": "/JPXDecode", "/Decode": [1, 0]}

    assert stored(image(deep, SIZE, facts)).suffix == ".jp2"
    assert bytes(stored(image(deep, SIZE, facts)).parts[0]) == deep
    assert numpy.abs(PdfImage(image(deep, SIZE, facts)).rgb().astype(int) - (values >> 8)).max() <= 1
    assert numpy.abs(PdfImage(image(colour, SIZE, facts)).rgb()[9, 9].astype(int) - [200, 120, 30]).max() <= 3


def test_bad_path_a_picture_far_larger_than_it_says_is_not_decoded(monkeypatch: pytest.MonkeyPatch) -> None:
    jpeg = cv2.imencode(".jpg", numpy.zeros((60, 60), numpy.uint8))[1].tobytes()
    monkeypatch.setattr(pdfimage, "IMAGE_MAX_PX", 100)

    with pytest.raises(PdfImageError, match="60 x 60"):
        PdfImage(image(jpeg, (5, 5), {"/Filter": "/DCTDecode", "/ColorSpace": "/DeviceGray"})).rgb()
