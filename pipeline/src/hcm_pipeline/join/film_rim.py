"""A part's film rim, cut from its alpha before the join composites it (docs/research/M8-join-interfaces.md §3; LESSONS 2026-12-02).

A frame with no crop ring is warped whole, so its alpha covers the film's black rim and sprocket strip too. A single frame's tiles
trim a thin rim at the layer's outer edge (`tiles/rim.py`), but in a join the rim of one part lies inside the mosaic, over or beside
the other part, where no outer edge is: 1 July and 22 August 1967 went live with black bands, wedges and sprocket holes. The rim is
found on the part's owner level: the black cells joined to its no-data outside, closed over the sprocket holes they ring, at most
`RIM_DEPTH_M` deep. Those cells keep no alpha, so the other part shows there, or nothing does.
"""

import math
from typing import Final

import cv2
import numpy
import numpy.typing

from hcm_pipeline.images import UInt8Array, as_uint8

#: An owner cell at or under this grey is the film's black (the rim reads 0 to 3; a scene's darkest field averages far above it).
RIM_BLACK: Final = 12
#: The deepest the rim and sprocket strip reach in from a part's edge, in ground metres (KH-4A's strip: about 1 km on the ground).
RIM_DEPTH_M: Final = 2000.0
#: The sprocket holes and the frame's labels the rim rings are closed over, up to this size in ground metres.
HOLE_M: Final = 300.0

Mask = numpy.typing.NDArray[numpy.bool_]


def _outside_joined(black: Mask, outside: Mask) -> Mask:
    """The black cells in a region of black and no data that holds some no data."""
    count, labels = cv2.connectedComponents(as_uint8(black | outside), connectivity=4)
    touching: Mask = numpy.zeros(count, numpy.bool_)
    touching[numpy.unique(labels[outside])] = True
    touching[0] = False
    found: Mask = touching[numpy.asarray(labels, numpy.intp)] & black
    return found


def rim_mask(grey: UInt8Array, alpha: UInt8Array, cell_m: float) -> Mask:
    """The part's rim on its owner level (True: cut), within `RIM_DEPTH_M` of its alpha's edge; beyond the level is no data too."""
    if not alpha.any():
        return numpy.zeros(alpha.shape, numpy.bool_)
    grey, inside = numpy.pad(grey, 1), numpy.pad(alpha > 0, 1)
    rim = _outside_joined(inside & (grey <= RIM_BLACK), ~inside)
    rim |= _islands(inside & ~rim, math.ceil((HOLE_M / cell_m) ** 2))
    depth = cv2.distanceTransform(as_uint8(inside), cv2.DIST_L2, cv2.DIST_MASK_PRECISE) * cell_m
    return (rim & (depth <= RIM_DEPTH_M))[1:-1, 1:-1]


def _islands(scene: Mask, most: int) -> Mask:
    """The regions of `scene` of at most `most` cells: a sprocket hole or a label the rim rings, never the scene itself."""
    _count, labels, stats, _centres = cv2.connectedComponentsWithStats(as_uint8(scene), connectivity=4)
    small: Mask = numpy.asarray(stats[:, cv2.CC_STAT_AREA] <= most, numpy.bool_)
    small[0] = False
    found: Mask = small[numpy.asarray(labels, numpy.intp)] & scene
    return found


def keep_of(grey: UInt8Array, alpha: UInt8Array, cell_m: float) -> numpy.typing.NDArray[numpy.float32]:
    """1 where the part's pixels count, 0 on its rim."""
    return numpy.asarray(~rim_mask(grey, alpha, cell_m), numpy.float32)
