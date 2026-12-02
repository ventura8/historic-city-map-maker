"""A long strip searched piece by piece (docs/research/M9-calibration.md §21): spans, a piece's own similarity, the proved piece kept."""

from dataclasses import replace
from types import SimpleNamespace
from typing import Final, cast

import cv2
import numpy
import pytest
from hcm_pipeline.calibrate import chain, pieces
from hcm_pipeline.calibrate.chain import find_frame
from hcm_pipeline.calibrate.pieces import Piece, PieceProof, best_proved, coarse_grid, coarse_piece, proof_box, spans
from hcm_pipeline.calibrate.proof import Proof
from hcm_pipeline.geo import FloatArray, Grid, MercatorBox, ground_scale, to_mercator
from hcm_pipeline.georef.corners import Assignment, Frame
from hcm_pipeline.images import UInt8Array

from tests.unit.calibrate_scene import nothing, scene_of, search_of

SIDE: Final = 3000
CELL_M: Final = 10.0
LEFT, TOP = to_mercator(26.0, 44.5)
GRID: Final = Grid(LEFT, TOP, CELL_M, SIDE, SIDE)
GROUND: Final = ground_scale(GRID.box().bounds().middle_lat)


def _world(seed: int = 3) -> UInt8Array:
    """Fields: random rectangles of random greys, as a 1960s film and a scene of today both show them."""
    rng = numpy.random.default_rng(seed)
    image = numpy.full((SIDE, SIDE), 120, numpy.uint8)
    for _ in range(2500):
        x, y = rng.integers(0, SIDE, 2)
        w, h = rng.integers(20, 160, 2)
        cv2.rectangle(image, (int(x), int(y)), (int(x + w), int(y + h)), int(rng.integers(30, 230)), -1)
    return image


def _frame(world: UInt8Array) -> Frame:
    """The world as a film at 10 m a pixel (the preview 3 times smaller), its columns running east."""
    small = numpy.asarray(cv2.resize(world, (SIDE // 3, SIDE // 3), interpolation=cv2.INTER_AREA), numpy.uint8)
    return Frame(small, 3.0, SIDE, SIDE)


def _orientation(shift_m: tuple[float, float] = (0.0, 0.0)) -> Assignment:
    """Film pixel to EPSG:3857 on `GRID`, moved by `shift_m` ground metres."""
    resolution = CELL_M
    dx, dy = shift_m[0] / GROUND, shift_m[1] / GROUND
    return Assignment(3, False, numpy.array([[resolution, 0.0, LEFT + dx], [0.0, -resolution, TOP + dy], [0.0, 0.0, 1.0]]))


def _error_m(matrix: FloatArray, truth: Assignment) -> float:
    film = numpy.array([[SIDE / 2, SIDE / 2, 1.0]]).T
    return float(numpy.hypot(*((matrix @ film)[:2, 0] - (truth.matrix @ film)[:2, 0]))) * GROUND


def test_happy_path_a_piece_finds_its_own_place_from_a_start_kilometres_off() -> None:
    """Scenarios: S-P06-HAPPY-STRIP-PIECES"""
    world = _world()
    coarse = coarse_grid(world, GRID, GROUND)
    start = _orientation((1500.0, -900.0))

    piece = coarse_piece(_frame(world), start, (800, 2200), coarse)

    assert piece is not None
    assert piece.agreed >= pieces.PIECE_MIN_AGREE
    assert _error_m(piece.matrix, _orientation()) < 2 * pieces.PIECE_CELL_GROUND_M


def test_bad_path_a_piece_over_another_place_agrees_on_nothing() -> None:
    """Scenarios: S-P06-BAD-STRIP-PIECES"""
    coarse = coarse_grid(_world(3), GRID, GROUND)

    assert coarse_piece(_frame(_world(4)), _orientation(), (800, 2200), coarse) is None
    assert pieces._consensus(numpy.zeros((3, 5), numpy.float32)) is None


def test_happy_path_pieces_run_along_the_film_where_their_middle_is_on_the_window() -> None:
    """Scenarios: S-P06-HAPPY-STRIP-PIECES"""
    frame = _frame(_world())
    window = MercatorBox(LEFT, TOP - 30_000 / GROUND, LEFT + 15_000 / GROUND, TOP)

    found = spans(_orientation(), frame, window, GROUND)

    assert found
    assert all(abs((last - first) * CELL_M * GROUND - pieces.PIECE_ALONG_GROUND_M) < 2 * CELL_M for first, last in found)
    assert all((first + last) / 2 * CELL_M * GROUND <= 15_000 for first, last in found)
    box = proof_box(Piece(found[0], _orientation(), _orientation().matrix, 9), frame, GRID.box(), GROUND)
    assert box.left >= GRID.box().left
    assert box.top <= GRID.box().top


def _proof(inliers: int) -> Proof:
    return cast(Proof, SimpleNamespace(inliers=inliers, tried=inliers + 10))


def test_happy_path_of_the_proved_pieces_the_one_most_tiles_agree_on_is_kept() -> None:
    """Scenarios: S-P06-HAPPY-STRIP-PIECES"""
    box = GRID.box()
    many = [Piece((index, index + 10), _orientation(), _orientation().matrix, 20 - index) for index in range(6)]
    proofs = {0: None, 1: 70, 2: 120, 3: 90, 4: 300}
    asked: list[int] = []
    lines: list[str] = []

    def prove(piece: Piece) -> PieceProof | None:
        asked.append(piece.columns[0])
        found = proofs.get(piece.columns[0])
        return None if found is None else PieceProof(piece, _proof(found), box)

    kept = best_proved(many, prove, lines.append)

    assert kept is not None
    assert kept.proof.inliers == 120
    assert asked == [0, 1, 2, 3]
    assert lines[0].endswith("not proved")
    assert "proved: 120 of 130 tiles agree" in lines[2]


def test_bad_path_no_piece_proved_keeps_none_and_reads_at_most_the_budget() -> None:
    """Scenarios: S-P06-BAD-STRIP-PIECES"""
    many = [Piece((index, index + 10), _orientation(), _orientation().matrix, 9) for index in range(40)]
    asked: list[int] = []

    def refuse(piece: Piece) -> None:
        asked.append(piece.columns[0])

    assert best_proved(many, refuse, list[str]().append) is None
    assert len(asked) == pieces.PIECE_MAX_PROOFS


def test_bad_path_a_strip_camera_with_a_blank_preview_ends_not_found_after_its_pieces() -> None:
    """Scenarios: S-P06-BAD-STRIP-PIECES"""
    scene = scene_of()
    search = search_of(scene)
    blank = replace(search, frame=replace(search.frame, pixels=numpy.full_like(search.frame.pixels, 128)), sensor="KH-7")
    lines: list[str] = []

    found = find_frame(blank, nothing, lines.append)

    assert found.proof is None
    assert not any(line.startswith("strip piece") for line in lines)


def test_happy_path_a_strip_cameras_piece_is_proved_over_its_own_ground_and_narrows_the_crop(monkeypatch: pytest.MonkeyPatch) -> None:
    """Scenarios: S-P06-HAPPY-STRIP-PIECES"""
    scene = scene_of()
    search = search_of(scene)
    blank = replace(search, frame=replace(search.frame, pixels=numpy.full_like(search.frame.pixels, 128)), sensor="KH-7")
    true_piece = Piece((0, scene.size[0]), blank.orientations[0], scene.truth, 12)
    monkeypatch.setattr(chain, "found_pieces", lambda *_args: [true_piece])
    monkeypatch.setattr(pieces, "PIECE_PROOF_SIDE_GROUND_M", 1e9)
    monkeypatch.setattr(chain, "proof_box", lambda *_args: blank.window)
    lines: list[str] = []

    found = find_frame(blank, nothing, lines.append)

    assert found.proof is not None
    assert found.how == "votes"
    assert found.narrowed is not None
    assert found.votes[0] == 12
    assert any(line.startswith("strip piece: film columns 0") for line in lines)
