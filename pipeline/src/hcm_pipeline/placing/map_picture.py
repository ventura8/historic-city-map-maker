"""Preserve native pixels for the photo viewer when the georeferencer uses a smaller working scan."""

from pathlib import Path
from typing import Final

from hcm_pipeline.jobs import JobContext
from hcm_pipeline.objects import sha256_of
from hcm_pipeline.placing.original import single_original
from hcm_pipeline.raster import gdal
from hcm_pipeline.rasters import open_raster


JPEG_MAX_EDGE: Final = 65_500


def keep_picture(ctx: JobContext, canvas: Path, scan_edge: int) -> dict[str, object]:
    """A private JPEG only when the scan loses pixels. GDAL writes the source by strips at its original size."""
    original = single_original(ctx) if ctx.job.params.get("class") == "single" else None
    source = original or canvas
    dataset = open_raster(source)
    width, height = dataset.RasterXSize, dataset.RasterYSize
    if not scan_edge < max(width, height) <= JPEG_MAX_EDGE:
        dataset.Close()
        return {}
    name = "map-picture.jpg"
    target = ctx.local(name)
    gdal.Translate(str(target), dataset, format="JPEG", creationOptions=["QUALITY=92"]).Close()
    dataset.Close()
    ctx.publish(target, ctx.version_file(name), "image/jpeg")
    return {"mapPicture": {"width": width, "height": height, "sha256": sha256_of(target)}}
