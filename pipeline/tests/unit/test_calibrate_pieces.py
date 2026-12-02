"""A long strip searched piece by piece (docs/research/M9-calibration.md §21): spans, a piece's own similarity, the proved piece kept."""

from dataclasses import replace
from pathlib import Path
from types import SimpleNamespace
from typing import Final, cast

import cv2
import numpy
import pytest
from hcm_pipeline.calibrate import chain, pieces
from hcm_pipeline.calibrate.chain import find_frame
from hcm_pipeline.calibrate.pairs import ScanBox, piecewise_calibrated
from hcm_pipeline.calibrate.pieces import (
    Piece,
    PieceMap,
    PieceProof,
    coarse_grid,
    coarse_piece,
    joined,
    piecewise,
    proof_box,
    proved_pieces,
    seam_m,
    spans,
)
from hcm_pipeline.calibrate.poly import MatrixMap, fit_poly
from hcm_pipeline.calibrate.proof import Proof
from hcm_pipeline.calibrate.stored import StoredPiece, StoredTiles, piecewise_of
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


def _proof(inliers: int, matrix: FloatArray | None = None) -> Proof:
    mapping = None if matrix is None else MatrixMap(matrix)
    return cast(Proof, SimpleNamespace(inliers=inliers, tried=inliers + 10, mapping=mapping))


def _piece(first: int, agreed: int = 9, shift_m: float = 0.0) -> Piece:
    return Piece((first, first + 1400), _orientation(), _orientation((shift_m, 0.0)).matrix, agreed)


def test_happy_path_pieces_along_the_strip_are_proved_and_joined_into_one_map() -> None:
    """Scenarios: S-P06-HAPPY-STRIP-PIECES"""
    box = GRID.box()
    many = [_piece(first, 20 - index) for index, first in enumerate((0, 100, 700, 1400, 2100))]
    lines: list[str] = []

    def prove(piece: Piece) -> PieceProof | None:
        return None if piece.columns[0] == 700 else PieceProof(piece, _proof(100 + piece.columns[0] // 100, piece.matrix), box)

    proved = proved_pieces(many, prove, lines.append)
    kept = joined(proved, SIDE, GROUND, lines.append)
    mapping = piecewise(kept)

    assert [each.piece.columns[0] for each in proved] == [0, 1400, 2100]
    assert lines[1].endswith("not proved")
    assert [each.piece.columns[0] for each in kept] == [0, 1400, 2100]
    film = numpy.array([[300.0, 500.0], [1500.0, 2000.0], [3000.0, 10.0]])
    places = mapping.to_places(film)
    assert numpy.allclose(places, numpy.column_stack(_orientation().to_mercator(film[:, 0], film[:, 1])))
    assert numpy.allclose(mapping.to_film(places), film, atol=1e-6)


def test_happy_path_two_pieces_blend_across_their_overlap() -> None:
    """Scenarios: S-P06-HAPPY-STRIP-PIECES"""
    box = GRID.box()
    first, second = _piece(0), _piece(700, shift_m=20.0)
    mapping = piecewise([PieceProof(first, _proof(90, first.matrix), box), PieceProof(second, _proof(80, second.matrix), box)])
    middle = numpy.array([[1050.0, 100.0]])
    shift = (mapping.to_places(middle) - numpy.column_stack(_orientation().to_mercator(middle[:, 0], middle[:, 1])))[0, 0] * GROUND

    assert 5.0 < shift < 15.0
    assert seam_m(
        PieceMap(first.columns, MatrixMap(first.matrix)), PieceMap(second.columns, MatrixMap(second.matrix)), SIDE, GROUND
    ) == pytest.approx(20.0, abs=0.5)
    far = _piece(2000)
    assert seam_m(PieceMap(first.columns, MatrixMap(first.matrix)), PieceMap(far.columns, MatrixMap(far.matrix)), SIDE, GROUND) is None
    assert numpy.allclose(mapping.to_film(mapping.to_places(middle)), middle, atol=0.5)


def test_bad_path_a_piece_that_disagrees_at_a_seam_is_dropped() -> None:
    """Scenarios: S-P06-BAD-STRIP-PIECES"""
    box = GRID.box()
    right, wrong = _piece(0), _piece(700, shift_m=400.0)
    lines: list[str] = []

    kept = joined(
        [PieceProof(right, _proof(90, right.matrix), box), PieceProof(wrong, _proof(80, wrong.matrix), box)], SIDE, GROUND, lines.append
    )

    assert [each.piece.columns[0] for each in kept] == [0]
    assert "disagree 400 m at a seam" in lines[0]


def test_bad_path_no_piece_proved_keeps_none_and_reads_at_most_the_budget() -> None:
    """Scenarios: S-P06-BAD-STRIP-PIECES"""
    many = [_piece(index * 1400) for index in range(40)]
    asked: list[int] = []

    def refuse(piece: Piece) -> None:
        asked.append(piece.columns[0])

    assert proved_pieces(many, refuse, list[str]().append) == []
    assert joined([], SIDE, GROUND, list[str]().append) == []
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
    assert found.piecewise is not None
    assert len(found.pieces) == 1
    assert "strip pieces joined: 1 of 1 proved" in lines


def _rows(count: int) -> FloatArray:
    """Tiles of the `_orientation()` map over the film, a peak of 0.5 each."""
    rng = numpy.random.default_rng(5)
    film = rng.uniform(0, SIDE, (count, 2))
    places = numpy.column_stack(_orientation().to_mercator(film[:, 0], film[:, 1]))
    return numpy.column_stack((film, places, numpy.full(count, 0.5), numpy.full(count, 0.2)))


def test_happy_path_stored_pieces_come_back_as_the_joined_map_and_fit_the_scan(tmp_path: Path) -> None:
    """Scenarios: S-P06-HAPPY-STRIP-PIECES"""
    rows = _rows(400)
    forward = fit_poly(2, rows[:, :2], rows[:, 2:4])
    stored = StoredTiles(
        rows,
        2,
        0,
        0,
        44.4,
        None,
        (StoredPiece((0, 1500), forward, (0, 0, 1500, SIDE)), StoredPiece((1200, 3000), forward, (1200, 0, 3000, SIDE))),
    )

    back = StoredTiles.read(stored.write(tmp_path / "calibration.json"))
    mapping = piecewise_of(back.pieces)

    assert mapping is not None
    assert len(mapping.pieces) == 2
    assert numpy.allclose(mapping.to_places(rows[:5, :2]), rows[:5, 2:4], atol=0.01)
    found = piecewise_calibrated(back.rows, mapping.to_places, ScanBox(0, 0, SIDE, SIDE), 44.4)
    assert found is not None
    assert found.lattice is not None
    assert found.lattice.model == "polynomial"
    assert found.cross_validated_m is None


def test_bad_path_no_stored_pieces_or_too_few_tiles_give_no_joined_fit(tmp_path: Path) -> None:
    """Scenarios: S-P06-BAD-STRIP-PIECES"""
    rows = _rows(3)
    back = StoredTiles.read(StoredTiles(rows, 1, 0, 0, 44.4).write(tmp_path / "calibration.json"))

    assert back.pieces == ()
    assert piecewise_of(back.pieces) is None
    to_places = MatrixMap(_orientation().matrix).to_places
    assert piecewise_calibrated(rows, to_places, ScanBox(0, 0, SIDE, SIDE), 44.4) is None
    assert piecewise_calibrated(rows, to_places, ScanBox(SIDE * 2, 0, 10, 10), 44.4) is None
