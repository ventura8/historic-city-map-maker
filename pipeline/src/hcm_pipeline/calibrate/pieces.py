"""A long strip searched piece by piece when the frame-wide votes find nothing (docs/research/M9-calibration.md §21).

The 1966 KH-7 strip is not one similarity over a city: its hand points' affine holds within about 5 km and the frame-wide votes agree
on nothing, even under the true map. Here the film is cut into pieces of `PIECE_ALONG_GROUND_M` along it, every `PIECE_STEP_GROUND_M`;
each piece's own similarity comes from tiles of the edge-direction filter on the preview, searched `PIECE_SEARCH_GROUND_M` around the
footprint's map, and then the unchanged proof (`dense.py`, every gate) decides over `PIECE_PROOF_SIDE_GROUND_M` around the piece. Of the
pieces proved, the one with most agreeing tiles is kept: its map holds over its own ground, and the crop is that ground.
"""

import math
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Final

import cv2
import numpy

from hcm_pipeline.calibrate.poly import Image
from hcm_pipeline.calibrate.proof import Proof
from hcm_pipeline.geo import FloatArray, Grid, MercatorBox
from hcm_pipeline.georef.corners import Assignment, Frame, apply, warp_onto
from hcm_pipeline.images import UInt8Array

PIECE_SENSORS: Final = frozenset({"KH-7"})
PIECE_ALONG_GROUND_M: Final = 10_000.0
PIECE_STEP_GROUND_M: Final = 1_700.0
PIECE_PROOF_SIDE_GROUND_M: Final = 20_000.0
PIECE_CELL_GROUND_M: Final = 30.0
PIECE_TILE_CELLS: Final = 48
PIECE_SEARCH_GROUND_M: Final = 4_000.0
PIECE_RANSAC_CELLS: Final = 3.0
PIECE_MIN_AGREE: Final = 8
PIECE_SCALE_TOLERANCE: Final = 0.12
PIECE_ROTATION_DEG: Final = 5.0
# How many pieces the proof may read at most, and how many proved end the search.
PIECE_MAX_PROOFS: Final = 16
PIECE_ENOUGH_PROVED: Final = 3
TILE_MIN_COVER: Final = 0.99
FLAT: Final = 1e-3
BLUR_CELLS: Final = 1.0
TENSOR_BLUR_CELLS: Final = 1.5


@dataclass(frozen=True)
class Piece:
    """A piece of the strip: its film columns, the orientation, the similarity its tiles agree on (film to EPSG:3857), their count."""

    columns: tuple[int, int]
    orientation: Assignment
    matrix: FloatArray
    agreed: int


@dataclass(frozen=True)
class PieceProof:
    """A proved piece: the piece, its proof and the box it was proved over."""

    piece: Piece
    proof: Proof
    box: MercatorBox


def edge_directions(image: Image) -> Image:
    """The edges' direction as a double angle (cos 2t, sin 2t), weighted by the root of their strength: which side of an edge is bright
    does not count (M9 §14)."""
    smooth = numpy.asarray(cv2.GaussianBlur(image, (0, 0), BLUR_CELLS), numpy.float32)
    gx, gy = cv2.Sobel(smooth, cv2.CV_32F, 1, 0), cv2.Sobel(smooth, cv2.CV_32F, 0, 1)
    cos = numpy.asarray(cv2.GaussianBlur(gx * gx - gy * gy, (0, 0), TENSOR_BLUR_CELLS), numpy.float32)
    sin = numpy.asarray(cv2.GaussianBlur(2 * gx * gy, (0, 0), TENSOR_BLUR_CELLS), numpy.float32)
    size = numpy.sqrt(cos * cos + sin * sin) + FLAT
    weight = numpy.sqrt(size) / size
    return numpy.asarray(numpy.dstack([cos * weight, sin * weight]), numpy.float32)


def spans(orientation: Assignment, frame: Frame, window: MercatorBox, ground: float) -> list[tuple[int, int]]:
    """The film's pieces whose middle lies on the window under `orientation`, along the film's columns."""
    along = _metres_per_column(orientation, frame) * ground
    width = max(1, round(PIECE_ALONG_GROUND_M / along))
    step = max(1, round(PIECE_STEP_GROUND_M / along))
    starts = range(frame.ground[0], max(frame.ground[0] + 1, frame.ground[1] - width + 1), step)
    return [(start, start + width) for start in starts if _middle_inside(orientation, frame, (start, start + width), window)]


def _metres_per_column(orientation: Assignment, frame: Frame) -> float:
    x, y = apply(orientation.matrix, numpy.array([0.0, float(frame.width)]), numpy.array([frame.height / 2] * 2))
    return max(math.hypot(float(x[1] - x[0]), float(y[1] - y[0])) / frame.width, 1e-9)


def _middle_inside(orientation: Assignment, frame: Frame, columns: tuple[int, int], window: MercatorBox) -> bool:
    x, y = apply(orientation.matrix, numpy.array([(columns[0] + columns[1]) / 2]), numpy.array([frame.height / 2]))
    return window.left <= float(x[0]) <= window.right and window.bottom <= float(y[0]) <= window.top


@dataclass(frozen=True)
class CoarseGrid:
    """The reference on the pieces' grid, as edge directions."""

    grid: Grid
    filtered: Image
    ground: float


def coarse_grid(reference: UInt8Array, grid: Grid, ground: float) -> CoarseGrid:
    """`reference` (on `grid`) at `PIECE_CELL_GROUND_M` a cell."""
    cell = PIECE_CELL_GROUND_M / ground
    width, height = max(1, round(grid.width * grid.resolution / cell)), max(1, round(grid.height * grid.resolution / cell))
    small = numpy.asarray(cv2.resize(reference.astype(numpy.float32), (width, height), interpolation=cv2.INTER_AREA), numpy.float32)
    return CoarseGrid(Grid(grid.left, grid.top, cell, width, height), edge_directions(small), ground)


def coarse_piece(frame: Frame, orientation: Assignment, columns: tuple[int, int], coarse: CoarseGrid) -> Piece | None:
    """The piece's own similarity from its tiles, when enough agree on a believable one."""
    film, inside = warp_onto(frame, orientation, coarse.grid)
    filtered = edge_directions(film.astype(numpy.float32))
    filtered[~inside] = 0
    rows = _tile_votes(filtered, inside.astype(numpy.float32), coarse, _piece_cells(frame, orientation, columns, coarse.grid))
    found = _consensus(rows)
    if found is None:
        return None
    similarity, agreed = found
    cells = numpy.array([[coarse.grid.resolution, 0.0, coarse.grid.left], [0.0, -coarse.grid.resolution, coarse.grid.top], [0, 0, 1.0]])
    moved = cells @ numpy.linalg.inv(numpy.vstack((similarity, [0.0, 0.0, 1.0]))) @ numpy.linalg.inv(cells) @ orientation.matrix
    return Piece(columns, orientation, numpy.asarray(moved, numpy.float64), agreed)


def _piece_cells(frame: Frame, orientation: Assignment, columns: tuple[int, int], grid: Grid) -> tuple[int, int, int, int]:
    """The grid cells the piece covers: left, top, right, bottom."""
    x = numpy.array([columns[0], columns[1], columns[1], columns[0]], numpy.float64)
    y = numpy.array([0.0, 0.0, frame.height, frame.height])
    u, v = grid.to_pixel(*apply(orientation.matrix, x, y))
    return math.floor(float(u.min())), math.floor(float(v.min())), math.ceil(float(u.max())), math.ceil(float(v.max()))


def _tile_votes(filtered: Image, inside: Image, coarse: CoarseGrid, cells: tuple[int, int, int, int]) -> FloatArray:
    """Each reference tile of the piece: its centre, where on the warped film it fits best, and the peak."""
    tile, reach = PIECE_TILE_CELLS, round(PIECE_SEARCH_GROUND_M / PIECE_CELL_GROUND_M)
    left, top, right, bottom = cells
    rows = []
    for v in range(max(top, reach), min(bottom, coarse.grid.height - tile - reach) - tile, tile // 2):
        for u in range(max(left, reach), min(right, coarse.grid.width - tile - reach) - tile, tile // 2):
            row = _tile_vote(filtered, inside, coarse.filtered, (u, v), (tile, reach))
            if row is not None:
                rows.append(row)
    return numpy.array(rows, numpy.float64).reshape(-1, 5)


def _tile_vote(
    filtered: Image, inside: Image, reference: Image, place: tuple[int, int], sizes: tuple[int, int]
) -> tuple[float, float, float, float, float] | None:
    u, v = place
    tile, reach = sizes
    template = reference[v : v + tile, u : u + tile]
    if float(inside[v : v + tile, u : u + tile].mean()) < TILE_MIN_COVER or float(template.std()) < FLAT:
        return None
    scores = cv2.matchTemplate(filtered[v - reach : v + tile + reach, u - reach : u + tile + reach], template, cv2.TM_CCOEFF_NORMED)
    _, peak, _, at = cv2.minMaxLoc(scores)
    half = tile / 2
    return u + half, v + half, u - reach + at[0] + half, v - reach + at[1] + half, float(peak)


def _consensus(rows: FloatArray) -> tuple[FloatArray, int] | None:
    """The similarity most tiles agree on (window cell to film cell) and their count; None when it is not believable."""
    if len(rows) < PIECE_MIN_AGREE:
        return None
    source, target = numpy.ascontiguousarray(rows[:, :2], numpy.float32), numpy.ascontiguousarray(rows[:, 2:4], numpy.float32)
    similarity, mask = cv2.estimateAffinePartial2D(
        source, target, method=cv2.RANSAC, ransacReprojThreshold=PIECE_RANSAC_CELLS, maxIters=4000
    )
    found = None if similarity is None else (numpy.asarray(similarity, numpy.float64), int(numpy.count_nonzero(mask)))
    return found if found is not None and _believable(*found) else None


def _believable(similarity: FloatArray, agreed: int) -> bool:
    scale, rotation = math.hypot(similarity[0, 0], similarity[1, 0]), math.degrees(math.atan2(similarity[1, 0], similarity[0, 0]))
    return abs(scale - 1) <= PIECE_SCALE_TOLERANCE and abs(rotation) <= PIECE_ROTATION_DEG and agreed >= PIECE_MIN_AGREE


def proof_box(piece: Piece, frame: Frame, window: MercatorBox, ground: float) -> MercatorBox:
    """`PIECE_PROOF_SIDE_GROUND_M` around the piece's middle, inside the window."""
    x, y = apply(piece.matrix, numpy.array([(piece.columns[0] + piece.columns[1]) / 2]), numpy.array([frame.height / 2]))
    half = PIECE_PROOF_SIDE_GROUND_M / ground / 2
    cx, cy = float(x[0]), float(y[0])
    return MercatorBox(max(cx - half, window.left), max(cy - half, window.bottom), min(cx + half, window.right), min(cy + half, window.top))


def found_pieces(
    frame: Frame, orientations: Sequence[Assignment], coarse: CoarseGrid, window: MercatorBox, tick: Callable[[], None]
) -> list[Piece]:
    """Every piece whose tiles agree, most agreeing first (of equals, as the orientations and the film run)."""
    pieces = []
    for orientation in orientations:
        for columns in spans(orientation, frame, window, coarse.ground):
            tick()
            piece = coarse_piece(frame, orientation, columns, coarse)
            if piece is not None:
                pieces.append(piece)
    return sorted(pieces, key=lambda each: -each.agreed)


def best_proved(pieces: Sequence[Piece], prove: Callable[[Piece], PieceProof | None], say: Callable[[str], None]) -> PieceProof | None:
    """The proved piece with most agreeing tiles, of at most `PIECE_MAX_PROOFS` read, stopping at `PIECE_ENOUGH_PROVED`."""
    proved: list[PieceProof] = []
    for piece in pieces[:PIECE_MAX_PROOFS]:
        found = prove(piece)
        say(_line(piece, found))
        if found is not None:
            proved.append(found)
            if len(proved) >= PIECE_ENOUGH_PROVED:
                break
    return max(proved, key=lambda each: each.proof.inliers, default=None)


def _line(piece: Piece, found: PieceProof | None) -> str:
    verdict = "not proved" if found is None else f"proved: {found.proof.inliers} of {found.proof.tried} tiles agree"
    return f"strip piece: film columns {piece.columns[0]} to {piece.columns[1]}, {piece.agreed} tiles agree, {verdict}"
