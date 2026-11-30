"""Budgets: a series' canvas and its warp use one output's worth of scratch disk each, never a file per sheet (LESSONS 2026-11-30).

A 1990 join once kept every frame's warped copy at once (421 GB asked of 84 GB free). The stitched and grid imports read each sheet
through an in-memory VRT and write straight into one tiled compressed output; this measures the scratch folder while they run.
"""

import threading
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Final

import numpy
import pytest
from hcm_pipeline import rasters
from hcm_pipeline.contract import Errors
from hcm_pipeline.jobs import StepFailedError
from hcm_pipeline.placing import fullres, native_canvas, scratch
from hcm_pipeline.placing.raster_io import Pair
from hcm_pipeline.placing.render import SheetWarp, planned_bytes, render_sheets

SIDE: Final = 1024
ACROSS: Final = 3
# Nine colour sheets of 1,024 px (23.9 MB on disk) on a 3,132 px canvas (29.4 MB raw). Measured 2026-11-30, before and after:
# the canvas 50.2 MB -> 44.3 MB at 2,048 px a sheet (DEFLATE without, then with, the horizontal predictor), the warp written
# into 9.5 MB of tiles took 11.5 MB (rewritten tiles are appended). The budgets: the output alone, at most 60 % of its raw pixels.
CANVAS_SHARE: Final = 0.6
WARP_SHARE: Final = 0.6


def _sheets(folder: Path) -> list[fullres.Part]:
    rng = numpy.random.default_rng(1)
    rows, cols = numpy.mgrid[0:SIDE, 0:SIDE]
    parts = []
    for index in range(ACROSS * ACROSS):
        pixels = ((cols // 7 + rows // 11) * 13 % 256).astype(numpy.uint8) ^ rng.integers(0, 48, (SIDE, SIDE), numpy.uint8)
        path = rasters.write_geotiff(folder / f"sheet-{index}.tif", rasters.GeoTiff([pixels, pixels, pixels]))
        left, top = (index % ACROSS) * (SIDE - 37) + 13, (index // ACROSS) * (SIDE - 41) + 9
        parts.append(fullres.Part(path, (0, 0, SIDE, SIDE), fullres.affine(1, 0.01, left, -0.01, 1, top)))
    return parts


def _warps(parts: list[fullres.Part]) -> list[SheetWarp]:
    corners = [(0.0, 0.0), (SIDE, 0.0), (SIDE, SIDE), (0.0, SIDE)]
    warps = []
    for part in parts:
        left, top = part.matrix[0][2], part.matrix[1][2]
        pairs = tuple(Pair(x, y, 2.9e6 + (x + left) * 2.0, 5.55e6 - (y + top) * 2.0) for x, y in [*corners, (SIDE / 2, SIDE / 2)])
        warps.append(SheetWarp(part.path, numpy.array(corners), pairs))
    return warps


def _size(path: Path) -> int:
    """A file's size, or 0 once it is gone between the listing and the look."""
    try:
        return path.stat().st_size
    except FileNotFoundError:
        return 0


class Watch:
    """The scratch folder sampled while a call runs: its largest size and every file name it ever held."""

    def __init__(self, folder: Path) -> None:
        self.folder, self.peak, self.names, self._done = folder, 0, set[str](), threading.Event()

    def _sample(self) -> None:
        sizes = {path.name: _size(path) for path in self.folder.iterdir()}
        self.names.update(sizes)
        self.peak = max(self.peak, sum(sizes.values()))

    def _run(self) -> None:
        while not self._done.wait(0.005):
            self._sample()

    @contextmanager
    def running(self) -> Iterator[None]:
        thread = threading.Thread(target=self._run)
        thread.start()
        try:
            yield
        finally:
            self._done.set()
            thread.join()
            self._sample()


def _watched(folder: Path, call: Callable[[], object]) -> Watch:
    watch = Watch(folder)
    with watch.running():
        call()
    return watch


def test_happy_path_a_series_canvas_and_its_warp_never_keep_a_file_per_sheet(tmp_path: Path) -> None:
    """Scenarios: S-P20-HAPPY-SCRATCH"""
    sheets, work = tmp_path / "sheets", tmp_path / "work"
    sheets.mkdir()
    work.mkdir()
    parts = _sheets(sheets)
    record = fullres.Recorded(tuple(parts), (ACROSS * SIDE + 60, ACROSS * SIDE + 60))
    canvas = _watched(work, lambda: native_canvas.render(work / "stitched.tif", record, True))
    assert canvas.names <= {"stitched.tif", fullres.sidecar(work / "stitched.tif").name}
    assert canvas.peak <= native_canvas.planned_bytes(record, True) * CANVAS_SHARE
    (work / "stitched.tif").unlink()
    warps = _warps(parts)
    warp = _watched(work, lambda: render_sheets(warps, work / "warped.tif", 2.0, False))
    assert warp.names <= {fullres.sidecar(work / "stitched.tif").name, "warped.tif"}
    assert warp.peak <= planned_bytes(warps, 2.0) * WARP_SHARE


def test_bad_path_a_disk_short_of_the_canvas_fails_before_writing_and_says_how_much_and_where(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenarios: S-P20-BAD-NO-ROOM"""
    monkeypatch.setattr("shutil.disk_usage", lambda _folder: type("Usage", (), {"free": 1_200_000_000})())
    with pytest.raises(StepFailedError) as raised:
        scratch.require_room(tmp_path, 17_400_000_000)
    assert raised.value.code == Errors.IMPORT_NO_ROOM
    assert raised.value.params == {"needed": "17.4", "free": "1.2", "folder": str(tmp_path)}
    assert list(tmp_path.iterdir()) == []


def test_happy_path_a_disk_with_room_lets_the_render_start(tmp_path: Path) -> None:
    scratch.require_room(tmp_path, 1)
