"""`extract` of a SPOT scene: the one grey band the calibration reads, out of CNES's zip (docs/research/M32-spot.md §5).

A SPOT scene 1A product is a DIMAP folder: an XML record (`Dimap_Document`) that names its image (`DATA_FILE_PATH`) and its bands. The
record is found by its root, not by a file name, and the image by what it names, beside it. The panchromatic band is kept, else the red one,
else the first, as the frame's only segment, so `stitch`, `locate` and `georef` treat it as any frame that is not georeferenced. A zip
without such a record or image fails with `apiError.geodes.badFile` and is deleted: nothing is guessed about another layout.
"""

import posixpath
import zipfile
import zlib
from collections.abc import Iterator
from pathlib import Path
from typing import Any, Final

from hcm_pipeline.contract import Errors
from hcm_pipeline.jobs import Done, JobContext, StepFailedError, StepResult
from hcm_pipeline.raster import gdal
from hcm_pipeline.steps.common import gdal_step

RECORD_SUFFIXES: Final = (".dim", ".xml")
RECORD_MAX_BYTES: Final = 5_000_000
ROOT: Final = "Dimap_Document"
# The band's own names, best first: panchromatic (SPOT's `PAN`), then red (`XS2`, band 2 of HRV, HRVIR and HRG).
BAND_NAMES: Final = ("PAN", "XS2", "B2", "RED")
_ELEMENT: Final = gdal.CXT_Element
_TEXT: Final = gdal.CXT_Text
_ATTRIBUTE: Final = gdal.CXT_Attribute
Node = list[Any]  # GDAL's own tree: [kind, name, *children]
_UNREADABLE: Final = (zipfile.BadZipFile, zlib.error, EOFError, NotImplementedError, RuntimeError)


class NoImageError(ValueError):
    """The delivery is not the DIMAP folder a SPOT 1A scene is."""


def _children(node: Node, kind: int) -> Iterator[Node]:
    return (child for child in node[2:] if isinstance(child, list) and child[0] == kind)


def elements(node: Node, name: str) -> Iterator[Node]:
    """Every element called `name` in `node`, itself included, in document order."""
    if node[0] == _ELEMENT and node[1] == name:
        yield node
    for child in _children(node, _ELEMENT):
        yield from elements(child, name)


def _text(node: Node) -> str:
    return "".join(str(child[1]) for child in _children(node, _TEXT)).strip()


def _first_text(node: Node, name: str) -> str:
    return next((_text(found) for found in elements(node, name)), "")


def _href(node: Node) -> str:
    return next((_attribute_value(each) for each in _children(node, _ATTRIBUTE) if each[1] == "href"), "")


def _attribute_value(attribute: Node) -> str:
    return _text(attribute)


def image_name(record: Node) -> str:
    """The image file the record names; NoImageError for none."""
    name = next((_href(found) for found in elements(record, "DATA_FILE_PATH")), "")
    if not name:
        raise NoImageError("the scene's record names no image")
    return name


def band_of(record: Node) -> int:
    """The band to keep (from 1): panchromatic, else red, else the first."""
    bands = {
        _first_text(info, "BAND_DESCRIPTION").upper(): _first_text(info, "BAND_INDEX") for info in elements(record, "Spectral_Band_Info")
    }
    known = (bands[name] for name in BAND_NAMES if bands.get(name, "").isdecimal())
    return int(next(known, "1"))


def _parsed(text: bytes) -> Node | None:
    """GDAL's tree of an XML text (it expands no entity), or None when it is not a DIMAP record."""
    try:
        tree = gdal.ParseXMLString(text.decode("utf-8", "replace"))
    except RuntimeError:
        return None
    return next(elements(tree, ROOT), None) if tree else None


def _records(archive: zipfile.ZipFile) -> Iterator[tuple[str, Node]]:
    for info in archive.infolist():
        if info.filename.lower().endswith(RECORD_SUFFIXES) and info.file_size <= RECORD_MAX_BYTES:
            record = _parsed(archive.read(info))
            if record is not None:
                yield info.filename, record


def _member(archive: zipfile.ZipFile, record_name: str, image: str) -> str:
    """The image's own member: beside the record, whatever its case; an address out of the folder is none."""
    wanted = posixpath.normpath(posixpath.join(posixpath.dirname(record_name), image)).lower()
    found = next((name for name in archive.namelist() if name.lower() == wanted), None)
    if found is None:
        raise NoImageError("the image the scene's record names is not in the file")
    return found


def find_image(path: Path) -> tuple[str, int]:
    """The image's member of the zip and the band to keep; NoImageError when the file is not a SPOT 1A scene."""
    try:
        with zipfile.ZipFile(path) as archive:
            name, record = next(_records(archive), ("", None))
            if record is None:
                raise NoImageError("the file holds no record of a SPOT scene")
            return _member(archive, name, image_name(record)), band_of(record)
    except _UNREADABLE as error:
        raise NoImageError(f"the file is unreadable ({type(error).__name__})") from error


def _opened(path: str, band: int) -> gdal.Dataset:
    try:
        dataset = gdal.Open(path)
    except RuntimeError as error:
        raise NoImageError("the scene's image is unreadable") from error
    if dataset is None or band > dataset.RasterCount:
        raise NoImageError("the scene's image does not have the band its record names")
    return dataset


def write_band(delivery: Path, target: Path) -> Path:
    """The kept band as a GeoTIFF with no position: an L1A scene has none to trust."""
    member, band = find_image(delivery)
    dataset = _opened(f"/vsizip/{{{delivery}}}/{member}", band)
    gdal.Translate(str(target), dataset, format="GTiff", bandList=[band], creationOptions=["TILED=YES", "COMPRESS=DEFLATE"]).Close()
    dataset.Close()
    return target


class SpotExtractStep:
    name = "extract"

    def run(self, ctx: JobContext) -> StepResult:
        delivery = ctx.job.step("fetch").gcs_path
        if delivery is None:
            raise StepFailedError(Errors.GEODES_BAD_FILE, "the job has no fetched delivery")
        staged, target = ctx.stage(delivery), ctx.local("segments/a.tif")
        try:
            gdal_step(ctx, lambda: write_band(staged, target), "read the SPOT scene's image")
        except NoImageError as error:
            ctx.services.objects.delete(delivery)
            raise StepFailedError(Errors.GEODES_BAD_FILE, str(error)) from error
        published = ctx.publish(target, ctx.work_file("segments/a.tif"), "image/tiff")
        target.unlink()
        ctx.unstage(delivery)
        return Done(published)
