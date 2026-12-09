"""Measure the final EPSG:3857 image before its preview or tiles are reduced, and check it against its originals (`resolution_check`)."""

import math
from dataclasses import dataclass
from pathlib import Path

from hcm_pipeline.contract import Errors
from hcm_pipeline.geo import ground_scale, to_lnglat
from hcm_pipeline.jobs import Done, JobContext, StepFailedError
from hcm_pipeline.paper_margin import trim_paper
from hcm_pipeline.rasters import raster_info
from hcm_pipeline.resolution_check import check


@dataclass(frozen=True)
class RedrawBase:
    width: int
    height: int
    pixel: float

    def check(self, width: int, height: int, pixel: float) -> None:
        if width < self.width or height < self.height or pixel > self.pixel * (1 + 1e-9):
            detail = f"redraw {width} x {height} at {pixel} m/px, base {self.width} x {self.height} at {self.pixel} m/px"
            raise StepFailedError(Errors.REDRAW_RESOLUTION, detail)


def redraw_base(ctx: JobContext) -> RedrawBase | None:
    """Read the rendered size of the version this redraw names, including versions measured before redraw guards existed."""
    if ctx.job.params.get("fullResolution") is not True:
        return None
    base = ctx.read(ctx.version_path(str(ctx.job.params["basedOn"]))) or {}
    size = base.get("nativeResolution")
    if isinstance(size, dict):
        return RedrawBase(int(size["width"]), int(size["height"]), float(size["crsMetresPerPixel"]))
    return _cog_size(ctx, base.get("output"))


def _cog_size(ctx: JobContext, output: object) -> RedrawBase:
    cog = output.get("cogPath") if isinstance(output, dict) else None
    if isinstance(cog, str):
        info = raster_info(ctx.stage(cog, "base-cog.tif"))
        if info.geotransform is not None:
            return RedrawBase(info.width, info.height, math.hypot(info.geotransform[1], info.geotransform[4]))
    raise StepFailedError(Errors.REDRAW_RESOLUTION, "the base version has no recorded raster size or measurable COG")


def publish_warped(ctx: JobContext, path: Path, base: RedrawBase | None = None) -> Done:
    """Publish the step's `warped.tif` and record its native pixel size, width and height on the version, with the resolution check's
    expected pixel and concerns (M20 §30)."""
    info = raster_info(path)
    if info.geotransform is None:
        msg = "The warped image has no geotransform"
        raise ValueError(msg)
    _, dx, _, top, dy, row_y = info.geotransform
    centre_y = top + (dy * info.width + row_y * info.height) / 2
    latitude = to_lnglat(0, centre_y)[1]
    pixel = math.hypot(dx, dy)
    if base is not None:
        base.check(info.width, info.height, pixel)
    metres = pixel * ground_scale(latitude)
    found = check(ctx, metres)
    result = ctx.publish(path, ctx.work_file("warped.tif"), "image/tiff")
    ctx.update_version(
        {
            "nativeResolution": {
                "metresPerPixel": metres,
                "crsMetresPerPixel": pixel,
                "width": info.width,
                "height": info.height,
                "measuredAt": ctx.now(),
                **found.as_record(),
            }
        }
    )
    return Done(result)


def publish_scan_warp(ctx: JobContext, path: Path, base: RedrawBase | None = None) -> Done:
    """Apply the version's paper margin before any consumer reads the warped scan."""
    trim_paper(path, ctx.version)
    return publish_warped(ctx, path, base)
