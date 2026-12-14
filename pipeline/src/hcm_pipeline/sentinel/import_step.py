"""Render the chosen summer acquisition and hand the dated raster to the shared publishing steps."""

import httpx

from hcm_pipeline.contract import Errors
from hcm_pipeline.documents import city_bounds
from hcm_pipeline.jobs import JobContext, StepFailedError, StepResult
from hcm_pipeline.model import SentinelImportParams
from hcm_pipeline.native_resolution import publish_warped
from hcm_pipeline.raster import gdal
from hcm_pipeline.sentinel.compose import NoSummerSceneError, historical_layer


def render(ctx: JobContext) -> StepResult:
    year = SentinelImportParams.of(ctx.job.params).year
    bounds = city_bounds(ctx.read(f"cities/{ctx.city}") or {})
    rgb = ctx.local("sentinel-rgb.tif")
    with httpx.Client(base_url=ctx.config.stac_url, timeout=60) as http:
        try:
            day = historical_layer(http, bounds, year, rgb)
        except NoSummerSceneError as error:
            raise StepFailedError(Errors.NO_SUMMER_SCENE, str(error), {"year": year}) from error
        except httpx.HTTPError as error:
            raise StepFailedError(Errors.REFERENCE_UNAVAILABLE, f"Sentinel-2 catalogue request failed for {year}") from error
    label = f"Sentinel-2, {day}"
    ctx.update_version({"date": day, "layerId": f"sentinel-2-{day}", "label": {"ro": label, "en": label}})
    warped = ctx.local("warped.tif")
    gdal.Warp(str(warped), str(rgb), dstAlpha=True, format="GTiff", creationOptions=["COMPRESS=DEFLATE"]).Close()
    return publish_warped(ctx, warped)
