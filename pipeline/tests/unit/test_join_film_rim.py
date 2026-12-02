"""A part's film rim, cut before the join composites it (`join/film_rim.py`; LESSONS 2026-12-02)."""

import numpy
import numpy.typing
from hcm_pipeline.join.canvas import Patch, PixelBox
from hcm_pipeline.join.compose import Layer, Levels, compose_block
from hcm_pipeline.join.film_rim import keep_of, rim_mask
from hcm_pipeline.join.tone import Linear, Tone

CELL_M = 50.0
CELLS = (40, 40)
RATIO = 4.0
SCENE = 90
DARK_FIELD = 30


def frame(x0: int, x1: int) -> tuple[numpy.typing.NDArray[numpy.uint8], numpy.typing.NDArray[numpy.uint8]]:
    """A warped frame on the owner level, valid in columns `x0` to `x1`: a scene, a black sprocket strip of 400 m along its
    bottom with bright holes in it, and a dark field touching its left edge."""
    grey = numpy.zeros(CELLS, numpy.uint8)
    alpha = numpy.zeros(CELLS, numpy.uint8)
    grey[:, x0:x1], alpha[:, x0:x1] = SCENE, 255
    grey[32:, x0:x1] = 2
    grey[34:36, x0 + 3 : x1 : 6] = 220
    grey[5:10, x0 : x0 + 4] = DARK_FIELD
    return grey, alpha


def test_bad_path_the_sprocket_strip_and_its_holes_are_cut_and_the_scene_kept() -> None:
    grey, alpha = frame(0, 40)

    rim = rim_mask(grey, alpha, CELL_M)

    assert bool(rim[32:, :].all())
    assert not bool(rim[:30, :].any())


def test_happy_path_a_frame_with_no_black_keeps_its_alpha_and_an_empty_one_has_no_rim() -> None:
    grey, alpha = frame(0, 40)
    grey[32:, :] = SCENE

    assert float(keep_of(grey, alpha, CELL_M).min()) == 1.0
    assert not bool(rim_mask(numpy.zeros(CELLS, numpy.uint8), numpy.zeros(CELLS, numpy.uint8), CELL_M).any())


def test_bad_path_black_deeper_than_the_rim_reaches_is_scene() -> None:
    grey, alpha = frame(0, 40)
    grey[:, :] = 2

    rim = rim_mask(grey, alpha, 200.0)

    assert bool(rim[0, 0])
    assert not bool(rim[20, 20])


class Cells:
    """A part read at four pixels a cell from its owner-level frame."""

    def __init__(self, grey: numpy.typing.NDArray[numpy.uint8], alpha: numpy.typing.NDArray[numpy.uint8]) -> None:
        self.grey, self.alpha = numpy.kron(grey, numpy.ones((4, 4), numpy.uint8)), numpy.kron(alpha, numpy.ones((4, 4), numpy.uint8))

    def read(self, box: PixelBox) -> Patch:
        return Patch(self.grey[box.y0 : box.y1, box.x0 : box.x1], self.alpha[box.y0 : box.y1, box.x0 : box.x1])


def test_bad_path_a_two_frame_join_shows_no_black_rim_where_its_frame_ends() -> None:
    """Two frames side by side, each with a black strip at its bottom: the mosaic is the other frame there, else no data.

    Scenarios: S-P05-BAD-JOIN-FILM-RIM"""
    a_grey, a_alpha = frame(0, 24)
    b_grey, b_alpha = frame(16, 40)
    b_grey[32:, 16:40], b_grey[:32, 16:40] = SCENE + 10, SCENE + 10
    b_grey[36:, 16:40] = 1
    layers = []
    for index, (grey, alpha) in enumerate(((a_grey, a_alpha), (b_grey, b_alpha))):
        weight = numpy.zeros(CELLS, numpy.float32)
        weight[:, :20] = 1.0 if index == 0 else 0.0
        if index:
            weight[:, 20:] = 1.0
        tone = Tone(Linear(), numpy.zeros(CELLS, numpy.float32))
        layers.append(Layer(Cells(grey, alpha), tone, weight, alpha > 0, keep_of(grey, alpha, CELL_M)))

    grey, alpha = compose_block(layers, PixelBox(0, 0, 160, 160), Levels(RATIO, RATIO))

    # Part a's strip, under part b's scene: part b shows; part b's own strip: no data, never black.
    assert int(grey[33 * 4 + 2, 18 * 4 + 2]) == SCENE + 10
    assert alpha[38 * 4 + 2, 30 * 4 + 2] == 0
    assert alpha[38 * 4 + 2, 4 * 4 + 2] == 0
    assert int(grey[10 * 4, 10 * 4]) == SCENE
    assert bool((grey[alpha > 0] > 10).all())
