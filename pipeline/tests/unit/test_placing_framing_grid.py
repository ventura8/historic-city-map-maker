"""An inner map grid is no frame (`placing/framing.py`): the plan of 1911 in four sheets prints its border on the outer sides only,
and its evenly spaced grid was taken for every sheet's neat line, so a strip of the city was cut away at each seam (lesson 929)."""

from pathlib import Path

import cv2
import numpy
import pytest
from hcm_pipeline.placing import framing, sheetwork

PAPER, INK = 245, 10
SIDE = 1200
FRAME = (100, 1000)


def _streets(grey: numpy.ndarray, box: tuple[int, int, int, int], seed: int, count: int = 1500) -> None:
    """Short street lines all over `box`, none long enough to be taken for a printed rule."""
    random = numpy.random.default_rng(seed)
    left, top, right, bottom = box
    for x, y, dx, dy in random.integers((left, top, -40, -40), (right - 40, bottom - 40, 40, 40), (count, 4)):
        end = (int(numpy.clip(x + dx, left, right)), int(numpy.clip(y + dy, top, bottom)))
        cv2.line(grey, (int(x), int(y)), end, INK, 1)


def _grid_sheet(seed: int) -> numpy.ndarray:
    """A sheet of four: a border on its top and left, the grid and the streets running off its right and its bottom."""
    grey = numpy.full((SIDE, SIDE), PAPER, numpy.uint8)
    _streets(grey, (100, 100, SIDE - 1, SIDE - 1), seed)
    for at in (FRAME[0], FRAME[1]):
        cv2.line(grey, (100, at), (SIDE - 1, at), INK, 2)
        cv2.line(grey, (at, 100), (at, SIDE - 1), INK, 2)
    return grey


def _framed_sheet(seed: int, bed: int = 0, count: int = 1500) -> numpy.ndarray:
    """A sheet whose drawing stops at its neat line, a title in its margin and, `bed` pixels wide, the scanner's black bed all round."""
    grey = numpy.full((SIDE, SIDE), PAPER, numpy.uint8)
    _streets(grey, (100, 100, 1000, 1000), seed, count)
    cv2.rectangle(grey, (100, 100), (1000, 1000), INK, 2)
    cv2.putText(grey, "Seria XI", (400, 1150), cv2.FONT_HERSHEY_SIMPLEX, 1.5, INK, 2)
    if bed:
        cv2.rectangle(grey, (0, 0), (SIDE - 1, SIDE - 1), INK, bed)
    return grey


def _write(folder: Path, sheets: list[numpy.ndarray]) -> list[Path]:
    paths = [folder / f"s{index}.png" for index in range(len(sheets))]
    for path, grey in zip(paths, sheets, strict=True):
        cv2.imwrite(str(path), grey)
    return paths


@pytest.mark.parametrize("turn", range(4))
def test_bad_path_a_grid_the_map_runs_past_is_not_taken_for_a_neat_line(tmp_path: Path, turn: int) -> None:
    """Scenarios: S-P20-BAD-ATLAS-INNER-GRID"""
    paths = _write(tmp_path, [numpy.ascontiguousarray(numpy.rot90(_grid_sheet(seed), turn)) for seed in range(4)])

    assert framing.series_neatlines(paths, 1.0) is None

    parts = sheetwork.read_parts([(path.name, path) for path in paths])
    # Every sheet keeps its streets to the scan's edge on its two inner sides; none is cut at the grid's last line.
    assert all(not part.frame and not part.unframed for part in parts)
    assert all(min(part.box[2] - part.box[0], part.box[3] - part.box[1]) >= 1080 for part in parts)


@pytest.mark.parametrize("count", [100, 300, 1500])
@pytest.mark.parametrize("bed", [0, 2, 30])
def test_happy_path_a_frame_the_drawing_stops_at_still_cuts_its_margin(tmp_path: Path, bed: int, count: int) -> None:
    """Scenarios: S-P20-HAPPY-NEATLINE-ATLAS"""
    frames = framing.series_neatlines(_write(tmp_path, [_framed_sheet(seed, bed, count) for seed in range(4)]), 1.0)

    assert frames is not None
    assert all(frame is not None and frame.confident for frame in frames)


def test_happy_path_one_sheet_drawn_past_its_frame_does_not_unframe_its_series(tmp_path: Path) -> None:
    """Scenarios: S-P20-HAPPY-NEATLINE-ATLAS"""
    sheets = [_framed_sheet(seed) for seed in range(4)]
    _streets(sheets[0], (1060, 100, SIDE - 1, 1000), 9)

    assert framing.series_neatlines(_write(tmp_path, sheets), 1.0) is not None
