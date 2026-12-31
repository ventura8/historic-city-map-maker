"""A sheet's ground is warped once into a file the merge's many reads share; with no room, or no original, it stays a VRT."""

from dataclasses import dataclass
from pathlib import Path
from typing import Final, NamedTuple

import numpy
import pytest
from hcm_pipeline.documents import ScanInfo
from hcm_pipeline.geo import Grid, MercatorBox
from hcm_pipeline.join.canvas import DatasetSource, Patch, PixelBox, aligned_box, level_grid
from hcm_pipeline.join.ground_file import ground_target
from hcm_pipeline.join.plan import Part
from hcm_pipeline.join.warping import Warper

from tests.fakes.world import PipelineWorld
from tests.unit.test_placing_original import GEOREF, regeoref

LEFT: Final = 2_905_000.0
TOP: Final = 5_535_000.0
SCAN: Final = (220, 200)
SCAN_PX_M: Final = 10.0
AROUND_M: Final = 4000.0
CORNERS: Final = ((0.0, 0.0), (220.0, 0.0), (0.0, 200.0), (220.0, 200.0), (110.0, 90.0))
NODES: Final = tuple((u, v, LEFT + u * SCAN_PX_M + v * 0.2, TOP - v * SCAN_PX_M) for u, v in CORNERS)


class Usage(NamedTuple):
    total: int
    used: int
    free: int


@dataclass(frozen=True)
class Seen:
    """The kind of file the sheet's ground was read from, its pixels over the window, and the ground files left afterwards."""

    kind: str
    patch: Patch
    left: list[Path]


def _seen(world: PipelineWorld, folder: Path, monkeypatch: pytest.MonkeyPatch, free: int) -> Seen:
    ctx, _scan = regeoref(world, folder)
    monkeypatch.setattr("hcm_pipeline.join.ground_file.shutil.disk_usage", lambda _folder: Usage(free, 0, free))
    part = Part(ctx.version, ScanInfo("scan.tif", *SCAN, "0", "p.webp", 1.0), GEOREF, "sheet-1", None, 0)
    box = aligned_box(MercatorBox(LEFT - AROUND_M, TOP - AROUND_M, LEFT + AROUND_M, TOP + AROUND_M))
    grid = level_grid(box, 15)
    with Warper(ctx, box).rendered(part, NODES, grid) as (file, _size):
        (own,) = ctx.workdir.glob("*-own.*")
        source = DatasetSource(file)
        patch = source.read(PixelBox(0, 0, grid.width, grid.height))
        source.close()
    return Seen(own.suffix, patch, list(ctx.workdir.glob("*-own.*")))


def test_happy_path_an_originals_ground_is_one_file_with_the_pixels_of_a_lazy_warp(
    world: PipelineWorld, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenarios: S-P05-HAPPY-JOIN-GROUND-FILE"""
    kept = _seen(world, tmp_path / "kept", monkeypatch, 10**12)
    lazy = _seen(world, tmp_path / "lazy", monkeypatch, 1)

    assert (kept.kind, lazy.kind) == (".tif", ".vrt")
    assert numpy.count_nonzero(kept.patch.alpha) > 0
    assert numpy.array_equal(kept.patch.alpha, lazy.patch.alpha)
    assert numpy.abs(kept.patch.grey.astype(int) - lazy.patch.grey.astype(int)).max() <= 2
    assert (kept.left, lazy.left) == ([], [])


def test_bad_path_without_an_original_or_without_room_the_ground_stays_a_vrt(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Scenarios: S-P05-BAD-JOIN-GROUND-NO-ROOM"""
    ground = Grid(LEFT, TOP, 1.0, 1000, 500)
    needed = 1000 * 500 * 4 * 2

    monkeypatch.setattr("hcm_pipeline.join.ground_file.shutil.disk_usage", lambda _folder: Usage(needed, 0, needed))
    assert ground_target(tmp_path, "a-own", ground, original=False) == (tmp_path / "a-own.vrt", {"format": "VRT"})
    assert ground_target(tmp_path, "a-own", ground, original=True)[0] == tmp_path / "a-own.tif"

    monkeypatch.setattr("hcm_pipeline.join.ground_file.shutil.disk_usage", lambda _folder: Usage(needed, 1, needed - 1))
    assert ground_target(tmp_path, "a-own", ground, original=True) == (tmp_path / "a-own.vrt", {"format": "VRT"})
