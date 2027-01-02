"""Every way a PDF stores an image, read back pixel by pixel (docs/research/M20-import-local.md §3, *PDFs*): packed samples of any depth,
palettes, `/Decode`, masks, and the pictures that are taken out as they are."""

import zlib
from base64 import a85encode
from pathlib import Path

import numpy
import pytest
from hcm_pipeline.placing import pdfpixels
from hcm_pipeline.placing.pdfimage import PdfImage
from hcm_pipeline.placing.pdfvalues import PdfImageError
from hcm_pipeline.raster import gdal
from pypdf.generic import NameObject, StreamObject

from tests.unit.pdf_support import RNG, SIZE, WIDTH, Value, decoded, image, samples, stream, tiff_strip

FLATE: dict[str, Value] = {"/Filter": "/FlateDecode"}
SPACES = {1: "/DeviceGray", 3: "/DeviceRGB", 4: "/DeviceCMYK"}


def packed(values: numpy.ndarray, bits: int) -> numpy.ndarray:
    """Rows of `bits` a sample, each row starting on a byte."""
    flat = values.reshape(len(values), -1)
    each = (flat[:, :, None] >> numpy.arange(bits - 1, -1, -1)) & 1
    return numpy.packbits(each.reshape(len(values), -1).astype(numpy.uint8), axis=1)


def flat_image(values: numpy.ndarray, bits: int, space: Value, extra: dict[str, Value] | None = None) -> StreamObject:
    facts: dict[str, Value] = {"/ColorSpace": space, "/BitsPerComponent": bits, **FLATE, **(extra or {})}
    return image(zlib.compress(packed(values, bits).tobytes()), (values.shape[1], len(values)), facts)


@pytest.mark.parametrize("channels", [1, 3, 4])
@pytest.mark.parametrize("bits", [1, 2, 4, 8, 16])
def test_happy_path_samples_of_every_depth_keep_their_values(channels: int, bits: int) -> None:
    values = samples(channels, bits)

    pixels = decoded(flat_image(values, bits, SPACES[channels]))

    exact = values if bits == 16 and channels == 1 else values >> 8 if bits == 16 else values * 255 // ((1 << bits) - 1)
    assert pixels.kind == {1: "MINISBLACK", 3: "RGB", 4: "CMYK"}[channels]
    assert (pixels.values == exact).all()


@pytest.mark.parametrize("channels", [1, 3, 4])
@pytest.mark.parametrize("bits", [1, 2, 4, 8, 16])
@pytest.mark.parametrize("predictor", [2, 15])
def test_happy_path_differences_between_samples_are_undone(channels: int, bits: int, predictor: int) -> None:
    values = samples(channels, bits)
    if predictor == 2:
        rows = packed(numpy.diff(values, axis=1, prepend=0) % (1 << bits), bits)
    else:
        rows = numpy.diff(packed(values, bits), axis=0, prepend=numpy.uint8(0))
        rows = numpy.insert(rows, 0, 2, axis=1)
    parms: dict[str, Value] = {"/Predictor": predictor, "/Colors": channels, "/BitsPerComponent": bits, "/Columns": WIDTH}
    facts: dict[str, Value] = {"/ColorSpace": SPACES[channels], "/BitsPerComponent": bits, **FLATE, "/DecodeParms": parms}

    pixels = decoded(image(zlib.compress(rows.tobytes()), SIZE, facts))

    assert (pdfpixels.high_byte(pixels.values) == (values >> 8 if bits == 16 else values * 255 // ((1 << bits) - 1))).all()


def test_happy_path_every_packing_is_undone_alone_or_one_in_another(tmp_path: Path) -> None:
    values = samples(1, 8)
    plain = values.astype(numpy.uint8).tobytes()
    lzw = tiff_strip(tmp_path / "lzw.tif", values[:, :, 0].astype(numpy.uint8), "LZW")
    ways: list[tuple[bytes, Value]] = [
        (plain.hex().encode() + b">", "/ASCIIHexDecode"),
        (b"".join(bytes([0, byte]) for byte in plain) + b"\x80", "/RL"),
        (lzw, "/LZWDecode"),
        (a85encode(zlib.compress(plain)) + b"~>", ["/A85", "/Fl"]),
        (zlib.compress(plain + b"\n"), ["/FlateDecode"]),
    ]
    for data, filters in ways:
        found = decoded(image(data, SIZE, {"/ColorSpace": "/DeviceGray", "/Filter": filters}))
        assert (found.values == values).all()
    bare = decoded(image(plain, SIZE, {"/ColorSpace": ["/CalGray", {}]}))
    assert (bare.values == values).all()


@pytest.mark.parametrize("bits", [1, 2, 4, 8])
@pytest.mark.parametrize("channels", [1, 3])
def test_happy_path_a_palette_stays_one_and_cmyk_entries_become_pixels(tmp_path: Path, bits: int, channels: int) -> None:
    values, entries = samples(1, bits), RNG.integers(0, 256, (1 << bits, channels), numpy.uint8)
    lookup: Value = entries.tobytes() if bits < 8 else stream(entries.tobytes() + b"\x00")

    pixels = decoded(flat_image(values, bits, ["/Indexed", SPACES[channels], (1 << bits) - 1, lookup]))
    written = pdfpixels.write_tiff(tmp_path / "palette.tif", pixels)
    inks = RNG.integers(0, 256, (1 << bits, 4), numpy.uint8)
    of_inks = decoded(flat_image(values, bits, ["/Indexed", "/DeviceCMYK", (1 << bits) - 1, inks.tobytes()]))

    colours = numpy.broadcast_to(entries, (1 << bits, 3))[values[:, :, 0]]
    assert (pdfpixels.as_rgb(pixels) == colours).all()
    with gdal.Open(str(written)) as dataset:
        table = dataset.GetRasterBand(1).GetColorTable()
        assert table is not None
        assert table.GetColorEntry(1)[:3] == tuple(numpy.broadcast_to(entries, (1 << bits, 3))[1].tolist())
    assert of_inks.kind == "CMYK"
    assert (of_inks.values == inks[values[:, :, 0]]).all()


def test_happy_path_an_icc_profile_says_which_colours_a_palette_or_an_image_has() -> None:
    values = samples(1, 8)
    profile = stream(bytes(16) + b"RGB " + bytes(108))
    unnamed = stream(b"no profile", {"/N": 4})
    entries = RNG.integers(0, 256, (256, 3), numpy.uint8)

    assert (
        pdfpixels.as_rgb(decoded(flat_image(values, 8, ["/Indexed", ["/ICCBased", profile], 255, entries.tobytes()])))
        == entries[values[:, :, 0]]
    ).all()
    assert decoded(flat_image(samples(4, 8), 8, ["/ICCBased", unnamed])).kind == "CMYK"


def test_happy_path_decode_maps_the_samples_as_it_says() -> None:
    grey, deep, colour = samples(1, 8), samples(1, 16), samples(3, 8)

    turned = decoded(flat_image(grey, 8, "/DeviceGray", {"/Decode": [1, 0]}))
    narrowed = decoded(flat_image(colour, 8, "/DeviceRGB", {"/Decode": [0.2, 0.9, 0, 1, 1, 0]}))
    dark = decoded(flat_image(deep, 16, "/DeviceGray", {"/Decode": [1, 0]}))
    unread = decoded(flat_image(colour, 8, "/DeviceRGB", {"/Decode": [1, 0]}))

    assert (turned.values == 255 - grey).all()
    assert (narrowed.values[:, :, 0] == numpy.rint((0.2 + colour[:, :, 0] / 255 * 0.7) * 255)).all()
    assert (narrowed.values[:, :, 1] == colour[:, :, 1]).all()
    assert (narrowed.values[:, :, 2] == 255 - colour[:, :, 2]).all()
    assert dark.values.dtype == numpy.uint16
    assert (dark.values == 65535 - deep).all()
    assert (unread.values == colour).all()


def test_happy_path_lab_pixels_are_written_so_that_gdal_gives_their_colours(tmp_path: Path) -> None:
    # Mid grey, then a strong red (L 53, a 80, b 67).
    values = numpy.array([[[128, 128, 128], [135, 208, 195]]] * 2)
    space: Value = ["/Lab", {"/WhitePoint": [0.95, 1, 1.09], "/Range": [-128, 127, -128, 127]}]

    pixels = decoded(flat_image(values, 8, space))
    default = decoded(flat_image(values, 8, ["/Lab", {}], {"/Decode": [0, 100, -128, 127, -128, 127]}))
    written = gdal.Open(str(pdfpixels.write_tiff(tmp_path / "lab.tif", pixels))).ReadAsArray()

    assert (pixels.values == values).all()
    assert (default.values == values).all()
    # GDAL takes the page's white (D50) as it is: its greys are a little warm.
    assert numpy.ptp(written[:3, 0, 0].astype(int)) < 30
    assert written[0, 0, 1] > 220
    assert written[1, 0, 1] < 60
    assert pdfpixels.as_rgb(pixels)[0, 1, 0] > 220


@pytest.mark.parametrize("channels", [1, 3, 4])
def test_happy_path_a_soft_mask_becomes_how_opaque_each_pixel_is(tmp_path: Path, channels: int) -> None:
    values, soft = samples(channels, 8), samples(1, 8)

    pixels = decoded(flat_image(values, 8, SPACES[channels], {"/SMask": flat_image(soft, 8, "/DeviceGray")}))
    written = gdal.Open(str(pdfpixels.write_tiff(tmp_path / "soft.tif", pixels)))

    assert pixels.alpha is not None
    assert (pixels.alpha == soft[:, :, 0]).all()
    assert written.RasterCount == (2 if channels == 1 else 4)
    assert written.GetRasterBand(written.RasterCount).GetColorInterpretation() == gdal.GCI_AlphaBand
    if channels < 4:
        assert (pixels.values == values).all()


def test_happy_path_a_mask_of_another_size_a_stencil_and_a_range_of_colours_are_read_too() -> None:
    values, ink = samples(1, 16), samples(1, 1)
    small = flat_image(numpy.full((9, 7, 1), 200), 8, "/DeviceGray")
    large = flat_image(numpy.full((90, 70, 1), 200), 8, "/DeviceGray")
    stencil = image(packed(ink, 1).tobytes(), SIZE, {"/ImageMask": True})
    bytes_of_it = values >> 8

    for mask in (small, large):
        pixels = decoded(flat_image(values, 16, "/DeviceGray", {"/SMask": mask}))
        assert (pixels.values == bytes_of_it).all()
        assert pixels.alpha is not None
        assert (pixels.alpha == 200).all()
    painted = decoded(flat_image(bytes_of_it, 8, "/DeviceGray", {"/Mask": stencil}))
    assert painted.alpha is not None
    assert (painted.alpha == 255 * (1 - ink[:, :, 0])).all()
    keyed = decoded(flat_image(bytes_of_it, 8, "/DeviceGray", {"/Mask": [10, 90]}))
    assert keyed.alpha is not None
    assert ((keyed.alpha == 0) == ((bytes_of_it[:, :, 0] >= 10) & (bytes_of_it[:, :, 0] <= 90))).all()
    assert decoded(flat_image(bytes_of_it, 8, "/DeviceGray", {"/Mask": [10]})).alpha is None


def test_happy_path_a_mask_that_names_itself_is_read_once() -> None:
    values = samples(1, 8)
    found = flat_image(values, 8, "/DeviceGray")
    found[NameObject("/SMask")] = found

    pixels = decoded(found)

    assert pixels.alpha is not None
    assert (pixels.alpha == values[:, :, 0]).all()
    assert (PdfImage(found).rgb() == values).all()


def test_happy_path_16_bit_grey_is_drawn_by_its_high_byte_and_cmyk_by_what_its_inks_leave() -> None:
    deep, inks = samples(1, 16), samples(4, 8)

    grey = PdfImage(flat_image(deep, 16, "/DeviceGray")).rgb()
    colour = PdfImage(flat_image(inks, 8, "/DeviceCMYK")).rgb()

    assert (grey == deep >> 8).all()
    exact = (255 - inks[:, :, :3]) * (255 - inks[:, :, 3:]) / 255
    assert numpy.abs(colour - exact).max() <= 1


def test_bad_path_what_cannot_be_read_says_why() -> None:
    values = samples(1, 8)
    refused: list[StreamObject] = [
        flat_image(values, 8, ["/ICCBased", 3]),
        flat_image(values, 8, ["/ICCBased", stream(bytes(16) + b"Lab " + bytes(8), {"/N": 3})]),
        flat_image(values, 8, ["/Indexed", ["/Lab", {}], 255, bytes(768)]),
        flat_image(values, 16, ["/Indexed", "/DeviceRGB", 255, bytes(768)]),
        image(bytes(5000), SIZE, {"/ColorSpace": "/DeviceGray", "/BitsPerComponent": 3}),
        image(bytes(5000), SIZE, {}),
        image(b"x", SIZE, {"/Filter": "/CCITTFaxDecode", "/ColorSpace": "/DeviceGray"}),
        image(b"x", SIZE, {"/Filter": ["/DCTDecode", "/FlateDecode"], "/ColorSpace": "/DeviceGray"}),
        image(b"x", (40_000, 40_000), {"/ColorSpace": "/DeviceGray"}),
    ]
    for found in refused:
        with pytest.raises(PdfImageError):
            PdfImage(found).picture()
