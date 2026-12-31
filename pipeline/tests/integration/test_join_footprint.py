"""The merge warps a part over its own ground, in an empty frame of the window: a whole-window warp's pixels, not its empty rest."""

from pathlib import Path
from typing import Final

import numpy
from hcm_pipeline.geo import Grid, MercatorBox, zoom_resolution
from hcm_pipeline.join.canvas import OWNER_ZOOM, TONE_ZOOM, DatasetSource, PixelBox, aligned_box, level_grid
from hcm_pipeline.join.warping import footprint, framed, node_source
from hcm_pipeline.raster import gdal
from hcm_pipeline.rasters import driver_of

SIZE: Final = (600, 200)
PIXEL_M: Final = 2.0
LEFT: Final = 2_905_000.0
TOP: Final = 5_535_000.0
TPS: Final[dict[str, object]] = {"tps": True}


def _sheet(folder: Path, left: float = LEFT) -> Path:
    """A small sheet of noise, held by nodes slightly off a straight fit."""
    scan = folder / "sheet.tif"
    dataset = driver_of("GTiff").Create(str(scan), *SIZE, 1, gdal.GDT_Byte)
    dataset.GetRasterBand(1).WriteArray(numpy.random.default_rng(3).integers(1, 255, SIZE[::-1], numpy.uint8))
    dataset.Close()
    corners = [(0.0, 0.0), (600.0, 0.0), (0.0, 200.0), (600.0, 200.0), (300.0, 90.0)]
    nodes = [(u, v, left + u * PIXEL_M + v * 0.03, TOP - v * PIXEL_M + (3.0 if u == 300.0 else 0.0)) for u, v in corners]
    return node_source(scan, nodes, folder / "nodes.vrt")


def _warped(source: Path, grid: Grid, target: Path, **more: object) -> Path:
    box = grid.box()
    options = {**more, "outputBounds": (box.left, box.bottom, box.right, box.top), "xRes": grid.resolution, "yRes": grid.resolution}
    gdal.Warp(str(target), str(source), format="VRT", dstSRS="EPSG:3857", resampleAlg="bilinear", dstAlpha=True, **TPS, **options).Close()
    return target


def _window(side_m: float) -> tuple[MercatorBox, Grid]:
    box = aligned_box(MercatorBox(LEFT - side_m, TOP - side_m, LEFT + side_m, TOP + side_m))
    return box, level_grid(box, 16)


def test_happy_path_a_part_over_its_own_ground_reads_as_an_exact_whole_window_warp(tmp_path: Path) -> None:
    """Scenarios: S-P05-HAPPY-JOIN-FOOTPRINT"""
    source = _sheet(tmp_path)
    box, grid = _window(5000.0)

    ground = footprint(source, grid, TPS)
    own_grid = Grid(grid.left + ground.x0 * grid.resolution, grid.top - ground.y0 * grid.resolution, grid.resolution, *ground.size)
    framed_part = DatasetSource(framed(_warped(source, own_grid, tmp_path / "own.vrt"), ground, grid, tmp_path / "framed.vrt"))
    whole = DatasetSource(_warped(source, grid, tmp_path / "whole.vrt", errorThreshold=0))

    everything = PixelBox(0, 0, grid.width, grid.height)
    assert ground.size[0] * ground.size[1] < grid.width * grid.height / 4
    ours, theirs = framed_part.read(everything), whole.read(everything)
    assert numpy.count_nonzero(theirs.alpha) > 0
    assert numpy.array_equal(ours.alpha, theirs.alpha)
    # GDAL approximates a transform to an eighth of a pixel, which on pure noise is a few greys (2.8 measured of 255).
    assert numpy.abs(ours.grey.astype(int) - theirs.grey.astype(int)).mean() < 4
    for zoom in (TONE_ZOOM, OWNER_ZOOM):
        small, large = framed_part.averaged(level_grid(box, zoom)), whole.averaged(level_grid(box, zoom))
        assert numpy.array_equal(small.alpha > 0, large.alpha > 0)
        assert numpy.abs(small.alpha.astype(int) - large.alpha.astype(int)).max() <= 1
        assert numpy.abs(small.grey.astype(int) - large.grey.astype(int)).max() <= 4
    framed_part.close()
    whole.close()


def test_happy_path_a_cell_that_is_no_whole_number_of_pixels_keeps_the_averages_place(tmp_path: Path) -> None:
    """Scenarios: S-P05-HAPPY-JOIN-FOOTPRINT"""
    source = _sheet(tmp_path)
    box, _ = _window(5000.0)
    grid = Grid.over(box, 1.7)

    ground = footprint(source, grid, TPS)
    cell = zoom_resolution(TONE_ZOOM) / grid.resolution

    assert abs(ground.x0 / cell - round(ground.x0 / cell)) * cell <= 0.5
    assert abs(ground.y0 / cell - round(ground.y0 / cell)) * cell <= 0.5


def test_bad_path_a_part_outside_the_window_keeps_the_whole_empty_grid(tmp_path: Path) -> None:
    """Scenarios: S-P05-BAD-JOIN-FOOTPRINT-OUTSIDE"""
    source = _sheet(tmp_path, left=LEFT + 90_000.0)
    _, grid = _window(5000.0)

    assert footprint(source, grid, TPS) == PixelBox(0, 0, grid.width, grid.height)
