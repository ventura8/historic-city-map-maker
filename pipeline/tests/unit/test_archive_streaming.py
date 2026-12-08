"""Large-series allocations checked on small, real Group 4 sheets and the native TIFF writer."""

import tracemalloc
from collections.abc import Callable
from pathlib import Path

import numpy
import pytest
from hcm_pipeline import scan_tiles
from hcm_pipeline.placing import assemble, fullres, joins, native_canvas
from hcm_pipeline.raster import gdal
from hcm_pipeline.rasters import driver_of

EDGE = 384


def _sheet(path: Path) -> Path:
    options = ["NBITS=1", "COMPRESS=CCITTFAX4"]
    with driver_of("GTiff").Create(str(path), EDGE, EDGE, 1, gdal.GDT_Byte, options) as dataset:
        pixels = numpy.zeros((EDGE, EDGE), numpy.uint8)
        pixels[:, ::11] = 1
        dataset.GetRasterBand(1).WriteArray(pixels)
    return path


def _peak(work: Callable[[], object]) -> int:
    tracemalloc.start()
    try:
        work()
        return tracemalloc.get_traced_memory()[1]
    finally:
        tracemalloc.stop()


@pytest.mark.alone
def test_atlas_planning_keeps_profiles_after_each_sheet(tmp_path: Path) -> None:
    """Scenarios: S-P31-HAPPY-ATLAS-PAGES"""
    sheet = _sheet(tmp_path / "page.tif")
    baseline = _peak(lambda: assemble.Pages.read([sheet], EDGE))
    count = 64
    peak = _peak(lambda: assemble.Pages.read([sheet] * count, EDGE))
    assert peak < baseline + count * EDGE**2 // 3


@pytest.mark.alone
def test_native_mosaic_peak_follows_tile_size(tmp_path: Path) -> None:
    sheet = _sheet(tmp_path / "page.tif")
    parts = []
    for index in range(32):
        matrix = numpy.eye(3)
        matrix[0, 2] = index * EDGE
        parts.append(fullres.Part(sheet, (0, 0, EDGE, EDGE), matrix))

    def render(count: int) -> float:
        record = fullres.Recorded(tuple(parts[:count]), (count * EDGE, EDGE))
        return native_canvas.render(tmp_path / "out.tif", record, False)

    baseline = _peak(lambda: render(2))
    peak = _peak(lambda: render(len(parts)))
    assert peak < baseline + EDGE**2 * len(parts) // 2
    with gdal.Open(str(tmp_path / "out.tif")) as dataset:
        assert dataset.RasterCount == 1
        assert dataset.GetRasterBand(1).DataType == gdal.GDT_Byte
        end = dataset.GetRasterBand(1).ReadAsArray(31 * EDGE, 0, EDGE, 1)
        assert set(end.ravel().tolist()) == {0, 255}


def test_large_series_avoids_exhaustive_feature_matching() -> None:
    assert joins.joined([Path("unopened.tif")] * 1000) is None


@pytest.mark.alone
def test_detail_pack_peak_is_independent_of_payload_length(tmp_path: Path) -> None:
    target = tmp_path / "scan-tiles.bin"
    count, payload = 64, 128 * 1024

    def write() -> None:
        with target.open("wb") as output:
            scan_tiles.write(output, (bytes(payload) for _ in range(count)), (count * EDGE, EDGE), EDGE, count)

    assert _peak(write) < 4 * payload
    assert target.stat().st_size == scan_tiles.HEADER.size + 4 * (count + 1) + count * payload
