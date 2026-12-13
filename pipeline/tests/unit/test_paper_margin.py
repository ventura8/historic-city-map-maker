"""Warped paper against modern streets, an enclosed white patch, and an owner's per-version choices."""

from dataclasses import replace
from pathlib import Path

import numpy
import pytest
from hcm_pipeline.documents import GeorefInfo, Version
from hcm_pipeline.geo import to_lnglat
from hcm_pipeline.georef.transforms import Gcp
from hcm_pipeline.paper_margin import trim_paper
from hcm_pipeline.raster import gdal
from hcm_pipeline.rasters import driver_of
from hcm_pipeline.steps.export import Warped, write_cog


def sheet(path: Path) -> None:
    with driver_of("GTiff").Create(str(path), 32, 32, 4, gdal.GDT_Byte) as dataset:
        dataset.SetGeoTransform((0, 1, 0, 32, 0, -1))
        paper = numpy.full((32, 32), 248, numpy.uint8)
        paper[4:-4, 4:-4] = 50
        paper[12:20, 12:20] = 255
        for index in (1, 2, 3):
            dataset.GetRasterBand(index).WriteArray(paper)
        alpha = numpy.full(paper.shape, 255, numpy.uint8)
        alpha[0, 1] = 0
        alpha[16, 16] = 90
        dataset.GetRasterBand(4).SetColorInterpretation(gdal.GCI_AlphaBand)
        dataset.GetRasterBand(4).WriteArray(alpha)


def version() -> Version:
    return Version.of("v", {"layerId": "l", "origin": "upload", "state": "processing", "source": {"kind": "upload"}})


@pytest.mark.parametrize(("mode", "border"), [(None, 255), ("edge", 0), ("off", 255), ("hull", 0)])
def test_paper_and_enclosed_white(tmp_path: Path, mode: str | None, border: int) -> None:
    path = tmp_path / "warp.tif"
    sheet(path)
    trim_paper(path, replace(version(), margin_mode=mode))
    with gdal.Open(str(path)) as dataset:
        alpha = dataset.GetRasterBand(4).ReadAsArray()
        assert alpha[0, 0] == alpha[-1, -1] == border
        assert alpha[15, 15] == alpha[4, 4] == 255
        assert alpha[16, 16] == 90


def test_expanded_hull(tmp_path: Path) -> None:
    path = tmp_path / "warp.tif"
    sheet(path)
    points = []
    for index, (x, y) in enumerate(((8, 8), (24, 8), (8, 24))):
        lng, lat = to_lnglat(x, 32 - y)
        points.append(Gcp(str(index), x, y, lat, lng, True, "manual"))
    trim_paper(path, replace(version(), margin_mode="hull", georef=GeorefInfo("gcps", "affine", tuple(points))))
    with gdal.Open(str(path)) as dataset:
        alpha = dataset.GetRasterBand(4).ReadAsArray()
        assert alpha[10, 7] == alpha[12, 12] == 255
        assert alpha[24, 24] == 0


@pytest.mark.parametrize("kind", ["archive", "upload"])
def test_border_mask_survives_cog_export(tmp_path: Path, kind: str) -> None:
    path = tmp_path / "warp.tif"
    sheet(path)
    trim_paper(path, replace(version(), source={"kind": kind}))
    cog = write_cog(Warped.of(path), tmp_path / "layer.tif")
    with gdal.Open(str(cog)) as dataset:
        mask = dataset.GetRasterBand(1).GetMaskBand().ReadAsArray()
        # @S-P20-BAD-PAPER-FOOTPRINT
        assert mask[0, 1] == 0
        # @S-P20-HAPPY-PAPER-FOOTPRINT
        assert mask[0, 0] == mask[1, 1] == 255
        assert mask[15, 15] == 255


def test_coloured_barrier_and_transparent_outside(tmp_path: Path) -> None:
    path = tmp_path / "warp.tif"
    sheet(path)
    with gdal.Open(str(path), gdal.GA_Update) as dataset:
        values = numpy.full((32, 32), 255, numpy.uint8)
        values[0:3, :] = 0
        for index in (1, 2):
            dataset.GetRasterBand(index).WriteArray(values)
        values[8:24, 8:24] = 100
        values[9:23, 9:23] = 255
        dataset.GetRasterBand(3).WriteArray(values)
        alpha = numpy.full((32, 32), 255, numpy.uint8)
        alpha[0:3, :] = 0
        dataset.GetRasterBand(4).WriteArray(alpha)
    trim_paper(path, replace(version(), margin_mode="edge"))
    with gdal.Open(str(path)) as dataset:
        mask = dataset.GetRasterBand(4).ReadAsArray()
        assert mask[3, 10] == 0
        assert mask[8, 10] == mask[10, 10] == 255


def test_hull_without_enough_enabled_pairs_keeps_the_plan(tmp_path: Path) -> None:
    path = tmp_path / "warp.tif"
    sheet(path)
    georef = GeorefInfo("gcps", "affine", (Gcp("one", 8, 8, 0, 0),))
    trim_paper(path, replace(version(), margin_mode="hull", georef=georef))
    with gdal.Open(str(path)) as dataset:
        alpha = dataset.GetRasterBand(4).ReadAsArray()
        assert alpha[4, 4] == 255
        assert alpha[0, 0] == 0


def test_raster_without_alpha_keeps_its_last_colour_band(tmp_path: Path) -> None:
    path = tmp_path / "grey.tif"
    with driver_of("GTiff").Create(str(path), 8, 8, 1, gdal.GDT_Byte) as dataset:
        dataset.GetRasterBand(1).Fill(255)
    trim_paper(path, replace(version(), margin_mode="edge"))
    with gdal.Open(str(path)) as dataset:
        assert dataset.GetRasterBand(1).ReadAsArray().min() == 255
