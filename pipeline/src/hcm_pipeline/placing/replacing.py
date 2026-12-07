"""A replacing version placed from the pairs of the version it replaces (docs/research/M20-import-local.md §26, 2026-12-06).

"Replace existing layer" imports a sharper scan of a map already on the site: the same picture at a higher resolution. When the
layer's live version has accepted pairs, its pairs seed the new version's: each pair keeps its place on Earth and its pixel moves
to the new scan, by the size ratio when the two pictures' shapes agree within `ASPECT_TOLERANCE`, else by an image match (ORB
features, RANSAC similarity) between the two scans read small. The first mapping whose fit lands where the live version lies
(`replace_guard`) warps the series through those pairs (`placing/owner.py`): the report's method is `gcps`, so it always waits for
the owner's approval and never publishes itself. When no mapping lands there, the version waits for points (`off-place`); when
there is nothing to seed from (a new layer, a live version without pairs, a PDF, another class), the class's placer runs.

Seeding never fails the job (live 2026-12-06, job `ar-mxbtfxey-s-30a9e6e44c86`: the worker's signed-URL callable refused the live
version's scan and the job crashed in `place`). When the live version's scan cannot be staged or matched, the job log says which
version and why, and the class's placer runs instead, unless the size ratio's pairs already landed. A stop, a cancel or a full disk
still end the run as they always do.
"""

import math
from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Final

import cv2
import numpy
from numpy.typing import NDArray

from hcm_pipeline.archive.magic import sniff_file
from hcm_pipeline.contract import MIN_GCPS
from hcm_pipeline.documents import GeorefInfo, ScanInfo, Version
from hcm_pipeline.geo import FloatArray, MercatorBox
from hcm_pipeline.georef.transforms import Fit, Gcp, enabled_gcps, fit
from hcm_pipeline.jobs import JobContext, NoRoomError, RunStoppedError, StepResult
from hcm_pipeline.placing.output import wait_for_help
from hcm_pipeline.placing.owner import OWNER_METHOD, place_from_pairs
from hcm_pipeline.placing.raster_io import UInt8Array, read_working, tiled_copy
from hcm_pipeline.placing.replace_guard import OFF_PLACE, live_box, live_version, off_by
from hcm_pipeline.placing.series import series_of
from hcm_pipeline.steps.common import publish_scan
from hcm_pipeline.steps.gather import text_param
from hcm_pipeline.steps.warp import scan_size

SINGLE: Final = "single"
ASPECT_TOLERANCE: Final = 0.01
MATCH_PX: Final = 2000
MATCH_RATIO: Final = 0.8
MATCH_FEATURES: Final = 5000
MATCH_MIN_INLIERS: Final = 12
MATCH_RANSAC_PX: Final = 3.0
COLOUR_DIMS: Final = 3
KNN: Final = 2
SEED_SCAN: Final = "seed-scan.tif"
WORSE_FACTOR: Final = 2.0  # seeded pairs are refused when their error is more than this many times the live version's own
WORSE_EXTRA_M: Final = 20.0  # ... or more than this many metres above it, whichever allows more
UNMATCHED: Final = "The scan of version {version} could not be read to seed this one ({why}), so the usual placement runs instead."
NOTHING_LANDS: Final = "The pairs of the map already on the site do not fit this scan where that map lies: " + (
    "open the version and place a few points in the georeferencer."
)

Matrix = NDArray[numpy.float64]


@dataclass(frozen=True)
class Replaced:
    """The live version a replacing version seeds from: its pairs, the scan they were placed on and its footprint."""

    version_id: str
    georef: GeorefInfo
    scan: ScanInfo
    box: MercatorBox | None


def _usable(georef: GeorefInfo) -> bool:
    return not georef.weak_corners and len(enabled_gcps(georef.gcps)) >= MIN_GCPS[georef.transform]


def _parsed(version_id: str, record: Mapping[str, object]) -> Version | None:
    try:
        return Version.of(version_id, record)
    except ValueError:
        return None


def _replaced(version_id: str, record: Mapping[str, object]) -> Replaced | None:
    version = _parsed(version_id, record)
    scan, georef = (None, None) if version is None else (version.scan, version.georef)
    if scan is None or georef is None or not _usable(georef):
        return None
    return Replaced(version_id, georef, scan, live_box(record))


def replaced_of(ctx: JobContext) -> Replaced | None:
    """The layer's live version when it has a scan and enough accepted pairs to fit its transform; else None."""
    found = live_version(ctx)
    return None if found is None else _replaced(*found)


def same_aspect(old: tuple[int, int], new: tuple[int, int], tolerance: float = ASPECT_TOLERANCE) -> bool:
    """True when two pictures' width-to-height ratios agree within `tolerance`."""
    return abs((old[0] * new[1]) / max(old[1] * new[0], 1) - 1) <= tolerance


def scaled(gcps: tuple[Gcp, ...], old: tuple[int, int], new: tuple[int, int]) -> tuple[Gcp, ...]:
    """Each pair's pixel moved from a picture of size `old` to the same picture at size `new`; its place on Earth kept."""
    return moved(gcps, numpy.array([[new[0] / old[0], 0.0, 0.0], [0.0, new[1] / old[1], 0.0]]))


def moved(gcps: tuple[Gcp, ...], matrix: Matrix) -> tuple[Gcp, ...]:
    """Each pair's pixel through a 2 x 3 affine `matrix`; its place on Earth kept and its old residual dropped."""
    out = []
    for gcp in gcps:
        x, y = matrix @ numpy.array([gcp.x, gcp.y, 1.0])
        out.append(replace(gcp, x=float(x), y=float(y), residual_m=None))
    return tuple(out)


def _grey(image: UInt8Array) -> UInt8Array:
    return numpy.asarray(cv2.cvtColor(image, cv2.COLOR_RGB2GRAY) if image.ndim == COLOUR_DIMS else image, numpy.uint8)


@dataclass(frozen=True)
class _Seen:
    """A picture's ORB keypoints (pixels) and descriptors; None when it has too few to match."""

    points: FloatArray
    descriptors: numpy.ndarray | None


def _seen(image: UInt8Array) -> _Seen:
    keypoints, descriptors = cv2.ORB.create(nfeatures=MATCH_FEATURES).detectAndCompute(_grey(image), None)
    points = numpy.array([keypoint.pt for keypoint in keypoints], numpy.float64).reshape(-1, 2)
    return _Seen(points, descriptors if len(points) >= MATCH_MIN_INLIERS else None)


def _clear(pair: Sequence[cv2.DMatch]) -> bool:
    """A match clearly better than its runner-up (Lowe's ratio test)."""
    return len(pair) == KNN and pair[0].distance < MATCH_RATIO * pair[1].distance


def _pairs(old: _Seen, new: _Seen) -> tuple[FloatArray, FloatArray]:
    """The old and new points of the clear matches."""
    if old.descriptors is None or new.descriptors is None:
        return numpy.zeros((0, 2)), numpy.zeros((0, 2))
    found = cv2.BFMatcher(cv2.NORM_HAMMING).knnMatch(old.descriptors, new.descriptors, k=KNN)
    ids = numpy.array([(pair[0].queryIdx, pair[0].trainIdx) for pair in filter(_clear, found)], numpy.int64).reshape(-1, 2)
    return old.points[ids[:, 0]].reshape(-1, 2), new.points[ids[:, 1]].reshape(-1, 2)


def image_match(old: UInt8Array, new: UInt8Array) -> Matrix | None:
    """The similarity (2 x 3) from `old`'s pixels to `new`'s, by ORB features and RANSAC; None with too few agreeing matches."""
    source, target = _pairs(_seen(old), _seen(new))
    if len(source) < MATCH_MIN_INLIERS:
        return None
    # RANSAC finds no model on degenerate points: OpenCV then answers None, which its stubs do not say.
    fitted: tuple[numpy.ndarray | None, numpy.ndarray] = cv2.estimateAffinePartial2D(
        source, target, method=cv2.RANSAC, ransacReprojThreshold=MATCH_RANSAC_PX
    )
    matrix, mask = fitted
    if matrix is None or int(numpy.count_nonzero(mask)) < MATCH_MIN_INLIERS:
        return None
    return numpy.asarray(matrix, numpy.float64)


def matched(old_path: Path, new_path: Path, max_px: int = MATCH_PX) -> Matrix | None:
    """The full-size mapping from the old scan's pixels to the new one's, matched on both read at most `max_px` long."""
    old, new = read_working(old_path, max_px), read_working(new_path, max_px)
    small = image_match(old.image, new.image)
    if small is None:
        return None
    # full_new = small(full_old / old.scale) * new.scale: `scale` is full pixels per working pixel.
    linear = small[:, :2] * (new.scale / old.scale)
    return numpy.column_stack((linear, small[:, 2] * new.scale))


class SeedUnreadableError(RuntimeError):
    """The live version's scan could not be staged or matched: the class's placer runs instead (the job log says why)."""


def _match(ctx: JobContext, replaced: Replaced, new_path: Path) -> Matrix | None:
    """The image match against the live version's scan; `SeedUnreadableError` when it cannot be read or matched."""
    try:
        return matched(ctx.stage(replaced.scan.path, "replaced-scan.tif"), new_path)
    except RunStoppedError, NoRoomError:
        raise
    except Exception as error:  # a refused signed URL, a broken download or an unreadable scan: the placer runs instead
        why = f"{type(error).__name__}: {error}"
        ctx.log.warn(UNMATCHED.format(version=replaced.version_id, why=why), ctx.step)
        raise SeedUnreadableError(why) from error


def candidates(ctx: JobContext, replaced: Replaced, new_path: Path) -> Iterator[tuple[str, tuple[Gcp, ...]]]:
    """The seeded pairs by each way that applies, in order: the size ratio, then the image match (read only when asked for)."""
    old_size, new_size = (replaced.scan.width, replaced.scan.height), scan_size(new_path)
    gcps = tuple(enabled_gcps(replaced.georef.gcps))
    if same_aspect(old_size, new_size):
        yield "size", scaled(gcps, old_size, new_size)
    matrix = _match(ctx, replaced, new_path)
    if matrix is not None:
        yield "match", moved(gcps, matrix)


def _landed(
    ctx: JobContext, replaced: Replaced, found: Iterator[tuple[str, tuple[Gcp, ...]]], size: tuple[int, int]
) -> tuple[str, tuple[Gcp, ...]] | None:
    """The first seeded pairs whose fit lands where the live version lies and is about as good as its own (the image match read only
    when the size ratio's are refused)."""
    return next(((how, gcps) for how, gcps in found if _landing(ctx, replaced, gcps, size) is not None), None)


def footprint(fitted: Fit, size: tuple[int, int]) -> MercatorBox:
    """Where the fit puts the scan's four corners, as a north-up box."""
    xs, ys = fitted.transform.to_mercator(numpy.array([0.0, size[0], size[0], 0.0]), numpy.array([0.0, 0.0, size[1], size[1]]))
    return MercatorBox(float(xs.min()), float(ys.min()), float(xs.max()), float(ys.max()))


def error_m(fitted: Fit) -> float:
    """A fit's error in metres: the checkpoint's (the honest figure), and unbounded when it has none: never the pairs' own RMSE."""
    return math.inf if fitted.checkpoint_rmse_m is None else fitted.checkpoint_rmse_m


def _worse(replaced: Replaced, seeded: Fit) -> tuple[float, float] | None:
    """(live error, seeded error) when the seeded fit is much worse than the live version's own on its scan; else None."""
    own = fit(replaced.georef.transform, replaced.georef.gcps)
    if not isinstance(own, Fit):
        return None
    live, now = error_m(own), error_m(seeded)
    return (live, now) if now > max(WORSE_FACTOR * live, live + WORSE_EXTRA_M) else None


def _landing(ctx: JobContext, replaced: Replaced, gcps: tuple[Gcp, ...], size: tuple[int, int]) -> Fit | None:
    """The seeded pairs' fit when it lands where the live version lies (or it has no footprint) and is not much worse than its own."""
    fitted = fit(replaced.georef.transform, gcps)
    if not isinstance(fitted, Fit):
        return None
    if replaced.box is not None and off_by(footprint(fitted, size), replaced.box) is not None:
        return None
    worse = _worse(replaced, fitted)
    if worse is not None:
        ctx.log.info(
            f"pairs seeded from version {replaced.version_id} refused: {worse[1]:.1f} m against the live version's {worse[0]:.1f} m",
            ctx.step,
        )
        return None
    return fitted


def _sheet(ctx: JobContext) -> Path | None:
    """The single map's raster on this computer; None for another class or a PDF (its pages are the placer's)."""
    if text_param(ctx.job.params, "class") != SINGLE:
        return None
    sheets = series_of(ctx).sheets
    return _raster(sheets[0].path) if sheets else None


def _raster(path: Path) -> Path | None:
    return path if path.is_file() and sniff_file(path) != "pdf" else None


def _with_scan(ctx: JobContext, sheet: Path) -> JobContext:
    """The new scan published for the georeferencer, and the context that knows it."""
    scan = publish_scan(ctx, tiled_copy(sheet, ctx.local(SEED_SCAN)))
    ctx.update_version({"scan": scan.as_record()})
    return replace(ctx, version=replace(ctx.version, scan=scan))


def seed(ctx: JobContext) -> StepResult | None:
    """A replacing single map placed from the live version's pairs, or parked when none lands there; None: nothing to seed from, or
    the live version's scan could not be read (the class's placer runs)."""
    sheet = _sheet(ctx)
    if sheet is None:
        return None
    replaced = replaced_of(ctx)
    return None if replaced is None else _seeded(ctx, sheet, replaced)


def _seeded(ctx: JobContext, sheet: Path, replaced: Replaced) -> StepResult | None:
    try:
        landed = _landed(ctx, replaced, candidates(ctx, replaced, sheet), scan_size(sheet))
    except SeedUnreadableError:
        return None
    if landed is not None:
        how, gcps = landed
        ctx.log.info(f"{len(gcps)} pairs seeded from version {replaced.version_id} by {how}", ctx.step)
        return place_from_pairs(_with_scan(ctx, sheet), GeorefInfo(OWNER_METHOD, replaced.georef.transform, gcps))
    _with_scan(ctx, sheet)
    return wait_for_help(ctx, OFF_PLACE, NOTHING_LANDS)
