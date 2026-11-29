"""The native resolution of a warped image: an image without a geotransform is refused."""

from pathlib import Path
from typing import cast

import pytest
from hcm_pipeline.jobs import JobContext
from hcm_pipeline.native_resolution import publish_warped
from hcm_pipeline.raster import gdal


def test_bad_path_an_image_without_a_geotransform_is_refused(tmp_path: Path) -> None:
    plain = tmp_path / "plain.tif"
    driver = gdal.GetDriverByName("GTiff")
    assert driver is not None
    dataset = driver.Create(str(plain), 4, 3, 1)
    assert dataset is not None
    dataset.Close()

    with pytest.raises(ValueError, match="no geotransform"):
        publish_warped(cast(JobContext, object()), plain)
