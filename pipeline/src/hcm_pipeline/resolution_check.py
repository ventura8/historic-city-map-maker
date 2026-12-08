"""The resolution check of an archive version (docs/research/M20-import-local.md §30, the 1:2000 plan of 1994, 2026-12-08).

The layer "Planul Bucureștiului 1:2000, 1994" was published from a hand-built mosaic in which each of 514 original sheets (7008 x 9933
px) had been shrunk to about 1000 px: about 1 m a pixel where a 1:2000 plan scanned at 300 dpi gives 0.17 m. Nothing said so. The
check runs where the warped image is measured (`native_resolution.publish_warped`) and names, on the version's `nativeResolution`,
each reason its pixels look coarser than its originals:

- `coarse-for-scale`: a map of known scale 1:N whose ground pixel is coarser than a scan at `MIN_SCAN_DPI` gives (N x 2.54 cm / 150).
- `one-for-series`: one picture replacing a layer whose live version was placed from a series of several sheets (a mosaic of them).
- `coarser-than-live`: a replacing version coarser than the live version it replaces, by more than `LIVE_SLACK` (a smaller copy).

Each concern is logged with its figures; the version still renders, but approval waits for the owner's explicit confirmation
(`imagery.approve` with `acceptLowResolution`, `@hcm/shared` `resolutionConcerns`) and it never publishes on its own.
"""

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Final

from hcm_pipeline.jobs import JobContext
from hcm_pipeline.placing.replace_guard import live_version

INCH_M: Final = 0.0254
GOOD_SCAN_DPI: Final = 300  # what a map's original scan usually holds: the expected ground pixel
MIN_SCAN_DPI: Final = 150  # coarser than a scan at this many dpi, for the map's own scale, is not an original
LIVE_SLACK: Final = 1.25  # a replacing version may be this much coarser than the live one before it counts as a smaller copy
COARSE_FOR_SCALE: Final = "coarse-for-scale"
ONE_FOR_SERIES: Final = "one-for-series"
COARSER_THAN_LIVE: Final = "coarser-than-live"
RESOLUTION_CONCERNS: Final = (COARSE_FOR_SCALE, ONE_FOR_SERIES, COARSER_THAN_LIVE)


@dataclass(frozen=True)
class ResolutionCheck:
    """What the check found: the ground pixel the map's scale implies (None without a scale) and the concerns, in order."""

    expected_mpp: float | None
    concerns: tuple[str, ...]

    def as_record(self) -> dict[str, object]:
        record: dict[str, object] = {}
        if self.expected_mpp is not None:
            record["expectedMetresPerPixel"] = round(self.expected_mpp, 4)
        if self.concerns:
            record["concerns"] = list(self.concerns)
        return record


def expected_mpp(scale: int) -> float:
    """The ground metres per pixel of a map at 1:`scale` scanned at `GOOD_SCAN_DPI`."""
    return scale * INCH_M / GOOD_SCAN_DPI


def coarse_for_scale(mpp: float, scale: int) -> bool:
    """True when `mpp` is coarser than a scan at `MIN_SCAN_DPI` of a map at 1:`scale` gives (1:2000: 0.34 m)."""
    return mpp > scale * INCH_M / MIN_SCAN_DPI


def _int(value: object) -> int | None:
    return value if isinstance(value, int) and not isinstance(value, bool) and value > 0 else None


def _number(record: Mapping[str, object], key: str) -> float | None:
    value = record.get(key)
    return float(value) if isinstance(value, int | float) and not isinstance(value, bool) and value > 0 else None


def _child(record: Mapping[str, object], key: str) -> Mapping[str, object]:
    value = record.get(key)
    return value if isinstance(value, Mapping) else {}


def _one_picture(params: Mapping[str, object]) -> bool:
    return params.get("class") == "single" or params.get("sheets") == 1


def _mosaic_of_series(params: Mapping[str, object], live: Mapping[str, object]) -> bool:
    sheets = _int(_child(live, "source").get("sheetCount"))
    return _one_picture(params) and sheets is not None and sheets > 1


def _smaller_copy(mpp: float, live: Mapping[str, object]) -> bool:
    live_mpp = _number(_child(live, "nativeResolution"), "metresPerPixel")
    return live_mpp is not None and mpp > live_mpp * LIVE_SLACK


def live_concerns(params: Mapping[str, object], mpp: float, live: Mapping[str, object]) -> list[str]:
    """The concerns against the live version this one replaces: a series' mosaic, or a smaller copy of it."""
    found = [ONE_FOR_SERIES] if _mosaic_of_series(params, live) else []
    return found + ([COARSER_THAN_LIVE] if _smaller_copy(mpp, live) else [])


def _scale_concerns(mpp: float, scale: int | None) -> list[str]:
    return [COARSE_FOR_SCALE] if scale is not None and coarse_for_scale(mpp, scale) else []


def _logged(ctx: JobContext, concerns: list[str], mpp: float, scale: int | None, live_id: str) -> None:
    wanted = "unknown" if scale is None else f"{expected_mpp(scale):.2f}"
    for concern in concerns:
        ctx.log.warn(f"resolution {concern}: {mpp:.2f} m/px, 1:{scale} expects {wanted} m/px, live version {live_id}", ctx.step)


def check(ctx: JobContext, mpp: float) -> ResolutionCheck:
    """The resolution check of the version whose warped image measures `mpp` ground metres a pixel; nothing for other origins."""
    if ctx.version.origin != "archive":
        return ResolutionCheck(None, ())
    params = ctx.job.params
    scale = _int(params.get("scaleDenominator"))
    live = live_version(ctx)
    concerns = _scale_concerns(mpp, scale) + ([] if live is None else live_concerns(params, mpp, live[1]))
    _logged(ctx, concerns, mpp, scale, "none" if live is None else live[0])
    return ResolutionCheck(None if scale is None else expected_mpp(scale), tuple(concerns))
