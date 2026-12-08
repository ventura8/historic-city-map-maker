"""Measure the final EPSG:3857 image before its preview or tiles are reduced, and check it against its originals (`resolution_check`)."""

import math
from pathlib import Path

from hcm_pipeline.geo import ground_scale, to_lnglat
from hcm_pipeline.jobs import Done, JobContext
from hcm_pipeline.rasters import raster_info
from hcm_pipeline.resolution_check import check


def publish_warped(ctx: JobContext, path: Path) -> Done:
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
