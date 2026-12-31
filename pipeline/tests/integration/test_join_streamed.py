"""The merge's bounded composite: the same pixels as the whole-file one, and a scratch peak of one part, not all of them
(docs/research/M8-join-interfaces.md §3; LESSONS 2026-11-30: a 1990 join asked for 421 GB of 84 GB free)."""

import shutil
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from pathlib import Path
from typing import Final

import numpy
import pytest
from hcm_pipeline.geo import Grid
from hcm_pipeline.join import compose as compose_module
from hcm_pipeline.join import streamed as streamed_module
from hcm_pipeline.join.canvas import DatasetSource, PixelBox, TileSource
from hcm_pipeline.join.compose import BLEND_HALF_WIDTH_M, Layer, Levels, compose, weight_of
from hcm_pipeline.join.room import needed_to_merge
from hcm_pipeline.join.streamed import Small, Streamed, Unread, measured, piece_peak, sweep
from hcm_pipeline.join.tone import Linear, Tone
from hcm_pipeline.raster import gdal
from hcm_pipeline.rasters import GTIFF_OPTIONS, WEB_MERCATOR, driver_of, srs_wkt

from tests.integration.test_scratch_budgets import Watch

PARTS: Final = 10
WIDTH, HEIGHT, PART_W, STEP = 2560, 256, 320, 240
BLOCK: Final = 256
OWNER_RATIO, TONE_RATIO = 8.0, 16.0
CELL_M: Final = 13.6
GRID = Grid(100.0, 200.0, 2.0, WIDTH, HEIGHT)
OWNER_GRID = Grid(100.0, 200.0, 2.0 * OWNER_RATIO, WIDTH // 8, HEIGHT // 8)
TONE_GRID = Grid(100.0, 200.0, 2.0 * TONE_RATIO, WIDTH // 16, HEIGHT // 16)
LEVELS = Levels(OWNER_RATIO, TONE_RATIO)


def _part(path: Path, index: int) -> Path:
    """Part `index` warped on the whole grid: noise left to right, its last rows missing on the odd ones (a hole the others
    fill), every third one in colour."""
    rng = numpy.random.default_rng(index)
    colour = index % 3 == 1
    alpha = numpy.zeros((HEIGHT, WIDTH), numpy.uint8)
    alpha[: HEIGHT - 48 * (index % 2), index * STEP : index * STEP + PART_W] = 255
    planes = [numpy.where(alpha > 0, rng.integers(20, 236, (HEIGHT, WIDTH)), 0).astype(numpy.uint8) for _ in range(3 if colour else 1)]
    dataset = driver_of("GTiff").Create(str(path), WIDTH, HEIGHT, len(planes) + 1, gdal.GDT_Byte, list(GTIFF_OPTIONS))
    dataset.SetGeoTransform(GRID.geotransform())
    dataset.SetProjection(srs_wkt(WEB_MERCATOR))
    dataset.GetRasterBand(len(planes) + 1).SetColorInterpretation(gdal.GCI_AlphaBand)
    for band, plane in enumerate([*planes, alpha], start=1):
        dataset.GetRasterBand(band).WriteArray(plane)
    dataset.Close()
    return path


def _owner() -> numpy.typing.NDArray[numpy.uint8]:
    owner = numpy.zeros((HEIGHT // 8, WIDTH // 8), numpy.uint8)
    for index in range(PARTS):
        owner[:, (index * STEP + 40) // 8 :] = index + 1
    return owner


def _layers(sources: Sequence[TileSource], small: list[Small]) -> list[Layer]:
    owner = _owner()
    widths = numpy.full(owner.shape, BLEND_HALF_WIDTH_M, numpy.float32)
    rng = numpy.random.default_rng(99)
    return [
        Layer(
            source,
            Tone(Linear(1.0 + 0.03 * index, -2.0 * index), rng.normal(0.0, 0.05, (HEIGHT // 16, WIDTH // 16)).astype(numpy.float32)),
            weight_of(owner, index, widths, CELL_M),
            kept.covers,
        )
        for index, (source, kept) in enumerate(zip(sources, small, strict=True))
    ]


def _bands(path: Path) -> numpy.typing.NDArray[numpy.uint8]:
    dataset = gdal.Open(str(path))
    found = numpy.stack([dataset.GetRasterBand(band).ReadAsArray() for band in range(1, dataset.RasterCount + 1)])
    dataset.Close()
    return found


def _folders(root: Path) -> tuple[Path, Path, Path]:
    """The stored parts' folder, and one for each composite's scratch."""
    store, old, new = root / "store", root / "old", root / "new"
    for folder in (store, old, new):
        folder.mkdir()
    return store, old, new


@pytest.fixture
def blocks_of_256(monkeypatch: pytest.MonkeyPatch) -> None:
    for module in (compose_module, streamed_module):
        monkeypatch.setattr(module, "BLOCK_PX", BLOCK)
        monkeypatch.setattr(module, "COLOUR_BLOCK_PX", BLOCK)


@pytest.mark.usefixtures("blocks_of_256")
def test_happy_path_the_bounded_composite_is_pixel_identical_and_holds_one_part_at_a_time(tmp_path: Path) -> None:
    """Scenarios: S-P05-HAPPY-BOUNDED-MERGE"""
    store, old, new = _folders(tmp_path)
    stored = [_part(store / f"part-{index}.tif", index) for index in range(PARTS)]
    small = [measured(file, TONE_GRID, OWNER_GRID, CELL_M) for file in stored]

    def whole() -> None:
        files = [Path(shutil.copy(file, old / file.name)) for file in stored]
        compose(old / "warped.tif", GRID, _layers([DatasetSource(file) for file in files], small), LEVELS, lambda _done: None)

    @contextmanager
    def warp(index: int) -> Iterator[Path]:
        vrt = new / f"{index}.vrt"
        gdal.Warp(str(vrt), str(stored[index]), format="VRT", dstAlpha=True, resampleAlg="bilinear").Close()
        try:
            yield vrt
        finally:
            vrt.unlink()

    streamed = Streamed(new / "warped.tif", GRID, _layers([Unread()] * PARTS, small), LEVELS, True, lambda b, p: new / f"piece-{b}-{p}.tif")
    order = sweep([kept.covers for kept in small])
    ticks: list[float] = []
    before, after = Watch(old), Watch(new)
    with before.running():
        whole()
    with after.running():
        streamed.run(order, warp, ticks.append)

    numpy.testing.assert_array_equal(_bands(new / "warped.tif"), _bands(old / "warped.tif"))
    assert sorted(path.name for path in new.iterdir()) == ["warped.tif"]
    assert ticks[-1] == 1.0
    # Measured 2026-11-30, ten parts: the whole-file composite peaked at 2.86 MB (every part, 1.48 MB, and the 1.37 MB mosaic),
    # the bounded one at 1.41 to 1.47 MB (the mosaic, one part and the pieces of a band of blocks).
    assert after.peak < before.peak * 0.6
    output_bytes = (new / "warped.tif").stat().st_size
    assert after.peak <= 2 * output_bytes
    sizes = [file.stat().st_size for file in stored]
    assert after.peak <= needed_to_merge(sizes, WIDTH * HEIGHT, piece_peak(streamed.needs, streamed.every, order))


def test_happy_path_parts_are_cut_top_down_and_one_covering_nothing_comes_last() -> None:
    top, low, none = numpy.zeros((4, 4), bool), numpy.zeros((4, 4), bool), numpy.zeros((4, 4), bool)
    top[0, 0], low[2, 3] = True, True

    assert sweep([none, low, top]) == [2, 1, 0]


def test_happy_path_pieces_held_peak_where_most_blocks_still_wait() -> None:
    every = [PixelBox(0, 0, 10, 10), PixelBox(10, 0, 20, 10)]
    needs = [frozenset({0, 1}), frozenset({1, 2})]

    assert piece_peak(needs, every, [0, 1, 2]) == 300
    assert piece_peak(needs, every, [1, 0, 2]) == 300


def test_bad_path_a_part_a_block_never_reads_has_no_data_there() -> None:
    patch = Unread().read(PixelBox(0, 0, 3, 2))

    assert patch.alpha.shape == (2, 3)
    assert not patch.alpha.any()


def test_bad_path_the_merge_still_fails_early_when_one_part_and_the_mosaic_do_not_fit() -> None:
    assert needed_to_merge([300, 100], 50) == 300 + 400
    assert needed_to_merge([300, 100], 50, 70) == 300 + 400 + 560
