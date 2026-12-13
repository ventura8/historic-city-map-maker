"""Measure each used archive sheet in projected metres per source pixel before composing the mosaic."""

import math
from collections.abc import Sequence

from hcm_pipeline.geo import to_mercator, zoom_resolution
from hcm_pipeline.georef.transforms import Gcp, enabled_gcps
from hcm_pipeline.jobs import JobContext
from hcm_pipeline.join.correction import Node
from hcm_pipeline.join.plan import Part
from hcm_pipeline.join.warping import Warper

MIN_PAIRS = 2


def metres_per_px(gcps: Sequence[Gcp]) -> float | None:
    """Mercator metres a scan pixel between the first enabled pair and the one farthest from it in pixels, else None."""
    pairs = enabled_gcps(gcps)
    if len(pairs) < MIN_PAIRS:
        return None
    first = pairs[0]
    far = max(pairs[1:], key=lambda gcp: math.hypot(gcp.x - first.x, gcp.y - first.y))
    pixels = math.hypot(far.x - first.x, far.y - first.y)
    metres = math.dist(to_mercator(first.lng, first.lat), to_mercator(far.lng, far.lat))
    return metres / pixels if pixels > 0 else None


def _measured(warper: Warper, part: Part, nodes: Sequence[Node]) -> float | None:
    sharpest = warper.full(part, nodes)
    try:
        return metres_per_px(sharpest.georef.gcps)
    finally:
        warper.done_with(part, sharpest)


def finest_resolution(ctx: JobContext, warper: Warper, parts: Sequence[tuple[Part, Sequence[Node]]], asked: int) -> float:
    """Keep the finest measured pixel and the detail promised by previously rendered parts."""
    resolution = zoom_resolution(asked)
    for part, nodes in parts:
        metres = _measured(warper, part, nodes)
        if metres is not None and metres > 0:
            resolution = min(resolution, metres)
    ctx.log.info(f"joining at {resolution:.3f} projected metres per pixel", ctx.step)
    return resolution
