"""Measure the final EPSG:3857 image before its preview or tiles are reduced."""

import math
from pathlib import Path

from hcm_pipeline.geo import ground_scale, to_lnglat
from hcm_pipeline.jobs import Done, JobContext
from hcm_pipeline.rasters import raster_info


def publish_warped(ctx: JobContext, path: Path) -> Done:
    """Publish the step's `warped.tif` and record its native pixel size, width and height on the version."""
    info = raster_info(path)
    if info.geotransform is None:
        msg = "The warped image has no geotransform"
        raise ValueError(msg)
    _, dx, _, top, dy, row_y = info.geotransform
    centre_y = top + (dy * info.width + row_y * info.height) / 2
    latitude = to_lnglat(0, centre_y)[1]
    pixel = math.hypot(dx, dy)
    result = ctx.publish(path, ctx.work_file("warped.tif"), "image/tiff")
    ctx.update_version(
        {
            "nativeResolution": {
                "metresPerPixel": pixel * ground_scale(latitude),
                "crsMetresPerPixel": pixel,
                "width": info.width,
                "height": info.height,
                "measuredAt": ctx.now(),
            }
        }
    )
    return Done(result)
