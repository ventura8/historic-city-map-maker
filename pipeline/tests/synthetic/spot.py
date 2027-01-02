"""A synthetic SPOT scene as GEODES offers it (docs/research/M32-spot.md §2): the catalogue's item in its documented shape and a DIMAP
zip (GDAL's published SPOT 1A sample gives the record's elements) of the synthetic world's own frame. Every value is a test value."""

import hashlib
import io
import json
import zipfile
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Final

import numpy
from hcm_pipeline.images import UInt8Array
from hcm_pipeline.raster import gdal
from hcm_pipeline.rasters import driver_of

SCENE_ID: Final = "20942599107140921302P"
DATASET: Final = "SWH_SPOT123_L1"
FILE_PATH: Final = "/api/download/URN:FEATURE:DATA:gdh:00000000-0000-4000-8000-000000000001:V1/files/abc"


@dataclass(frozen=True)
class SpotZip:
    """What the zip holds: its bands' names, the file the record names, and whether the record is there."""

    bands: Sequence[str] = ("PAN",)
    named: str = "IMAGERY.TIF"
    record: bool = True


def record_xml(bands: Sequence[str], named: str) -> str:
    """METADATA.DIM: the elements the pipeline reads, as GDAL's SPOT 1A sample writes them."""
    infos = "".join(
        f"<Spectral_Band_Info><BAND_INDEX>{index}</BAND_INDEX><BAND_DESCRIPTION>{name}</BAND_DESCRIPTION></Spectral_Band_Info>"
        for index, name in enumerate(bands, start=1)
    )
    return (
        '<?xml version="1.0" encoding="ISO-8859-1"?><Dimap_Document><Metadata_Id/>'
        f'<Data_Access><Data_File><DATA_FILE_PATH href="{named}"/></Data_File></Data_Access>'
        f"<Image_Interpretation>{infos}</Image_Interpretation></Dimap_Document>"
    )


def _tiff(pixels: UInt8Array, bands: int, kept: int, folder: Path) -> bytes:
    """`pixels` as band `kept`; every other band blank, so a test sees which one was read."""
    path = folder / "imagery.tif"
    dataset = driver_of("GTiff").Create(str(path), pixels.shape[1], pixels.shape[0], bands, gdal.GDT_Byte)
    for index in range(1, bands + 1):
        dataset.GetRasterBand(index).WriteArray(pixels if index == kept else numpy.zeros_like(pixels))
    dataset.Close()
    return path.read_bytes()


def spot_zip(pixels: UInt8Array, folder: Path, spec: SpotZip | None = None, kept: int = 1) -> bytes:
    spec = spec or SpotZip()
    folder.mkdir(parents=True, exist_ok=True)
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("SCENE01/LEGAL.XML", "<Notice/>")
        archive.writestr("SCENE01/broken.xml", "<not closed")
        if spec.record:
            archive.writestr("SCENE01/METADATA.DIM", record_xml(spec.bands, spec.named))
        archive.writestr("SCENE01/IMAGERY.TIF", _tiff(pixels, len(spec.bands), kept, folder))
    return data.getvalue()


def spot_item(href: str, data: bytes, scene_id: str = SCENE_ID, title: str = "scene.zip") -> dict[str, object]:
    """One catalogue item: the quicklook and the data file, as CNES's documentation and pygeodes show them."""
    online = f"File size: {len(data)} bytes\n\nIs reference: false\n\nIs online: false\n\nDatatype: RAWDATA\n\n"
    md5 = hashlib.md5(data, usedforsecurity=False).hexdigest()
    return {
        "type": "Feature",
        "id": "URN:FEATURE:DATA:gdh:00000000-0000-4000-8000-000000000001:V1",
        "properties": {"scene_id": scene_id, "dataset": DATASET},
        "assets": {
            "quicklook.jpg": {"href": href, "type": "image/jpeg", "title": "quicklook.jpg", "roles": ["overview"]},
            title: {"href": href, "title": title, "roles": ["data"], "description": f"{online}Checksum MD5: {md5}"},
        },
    }


def search_answer(*items: dict[str, object]) -> str:
    return json.dumps({"type": "FeatureCollection", "features": list(items), "context": {"matched": len(items), "returned": len(items)}})
