"""M20 §23 (docs/research/M20-import-local.md): a composite's sheets in Firestore. A regeoref that names `sheetsFrom` reads that
version's sheets (`cities/{c}/layerVersions/{v}/sheets/{s}`: each sheet's own pairs, the excluded ones) for the warp, and writes one
sheet document per part of the parts record for its own version: the part's index, its original's name, its cell's box on the
canvas, its own pairs and exclusion carried over, and how far the whole map's transform puts its own pairs (`wholeMapErrorM`), so
the admin sees which sheets the whole map bends. A series of more than `SHEETS_MAX` parts writes none and says so."""

import math
from collections.abc import Mapping, Sequence
from typing import Final

import numpy

from hcm_pipeline.documents import GeorefInfo
from hcm_pipeline.geo import to_mercator
from hcm_pipeline.georef.transforms import enabled_gcps
from hcm_pipeline.jobs import JobContext
from hcm_pipeline.model import DocumentError, stamp
from hcm_pipeline.placing import fullres
from hcm_pipeline.placing.raster_io import Pair, WarpPlan
from hcm_pipeline.placing.sheet_plan import SheetFit, SheetPlans

SHEETS_MAX: Final = 1000
SHEET_ID_PREFIX: Final = "s"
Record = Mapping[str, object]


def sheet_id(index: int) -> str:
    """`s` and the part's index, four digits (`sheetIdOf` of `@hcm/shared`)."""
    return f"{SHEET_ID_PREFIX}{index:04d}"


def sheets_from(ctx: JobContext) -> str | None:
    """The version a regeoref renders the sheets of (`params.sheetsFrom`), else None."""
    found = ctx.job.params.get("sheetsFrom")
    return found if isinstance(found, str) and found else None


def _collection(ctx: JobContext, version_id: str) -> str:
    return f"{ctx.version_path(version_id)}/sheets"


def _pairs(georef: GeorefInfo) -> tuple[Pair, ...]:
    return tuple(Pair(gcp.x, gcp.y, *to_mercator(gcp.lng, gcp.lat)) for gcp in enabled_gcps(georef.gcps))


def _fit(record: Record) -> SheetFit | None:
    """A sheet's own fit, else None (no georef, or one the pipeline cannot read: the sheet keeps the whole map's)."""
    try:
        georef = GeorefInfo.of(record["georef"]) if "georef" in record else None
    except DocumentError:
        return None
    return None if georef is None else SheetFit(_pairs(georef), georef.transform)


def _indexed(record: Record | None) -> int | None:
    index = None if record is None else record.get("index")
    return index if isinstance(index, int) else None


def _records(ctx: JobContext, collection: str) -> dict[int, Record]:
    """The collection's sheets by index (a sheet with no index is skipped)."""
    records: dict[int, Record] = {}
    for found in ctx.services.store.list_ids(collection):
        record = ctx.services.store.get(f"{collection}/{found}")
        index = _indexed(record)
        if record is not None and index is not None:
            records[index] = record
    return records


def _plans(records: Mapping[int, Record]) -> tuple[dict[int, SheetFit], frozenset[int]]:
    """The sheets with their own fit, and the excluded ones."""
    own: dict[int, SheetFit] = {}
    excluded: set[int] = set()
    for index, record in records.items():
        fit = _fit(record)
        if fit is not None:
            own[index] = fit
        if record.get("excluded") is True:
            excluded.add(index)
    return own, frozenset(excluded)


def read_sheets(ctx: JobContext) -> tuple[SheetPlans, dict[int, Record]]:
    """The sheets of `sheetsFrom` as warp plans, and their records by index (to carry their pairs and exclusions over)."""
    version_id = sheets_from(ctx)
    if version_id is None:
        return SheetPlans(), {}
    records = _records(ctx, _collection(ctx, version_id))
    own, excluded = _plans(records)
    ctx.log.info(f"the sheets of {version_id}: {len(own)} with their own points, {len(excluded)} left out", ctx.step)
    return SheetPlans(own, excluded), records


def _box(cell: numpy.ndarray) -> dict[str, float]:
    left, top = cell.min(axis=0)
    right, bottom = cell.max(axis=0)
    return {
        "x": max(0.0, float(left)),
        "y": max(0.0, float(top)),
        "width": max(1.0, float(right - left)),
        "height": max(1.0, float(bottom - top)),
    }


def whole_map_error_m(fit: SheetFit, whole: fullres.Placer) -> float | None:
    """Ground metres (RMS) between the sheet's own pairs and where the whole map's transform puts their pixels; None without pairs."""
    if not fit.pairs:
        return None
    pixels = numpy.array([(pair.px, pair.py) for pair in fit.pairs], numpy.float64)
    places = whole.places(pixels)
    wanted = numpy.array([(pair.mx, pair.my) for pair in fit.pairs], numpy.float64)
    scale = math.cos(math.atan(math.sinh(float(wanted[:, 1].mean()) / 6378137.0)))
    return float(numpy.sqrt(numpy.mean(numpy.sum((places - wanted) ** 2, axis=1)))) * scale


def _document(part: fullres.Part, index: int, cell: numpy.ndarray, carried: Record | None, error: float | None) -> dict[str, object]:
    kept = {key: carried[key] for key in ("georef", "excluded") if carried is not None and key in carried}
    measured = {} if error is None else {"wholeMapErrorM": round(error, 2)}
    return {"index": index, "name": part.path.name[:200], "box": _box(cell), **kept, **measured}


def write_sheets(
    ctx: JobContext, parts: Sequence[fullres.Part], whole: WarpPlan, size: tuple[int, int], plans: tuple[SheetPlans, dict[int, Record]]
) -> int:
    """One sheet document per part for the version this run makes; how many were written (none past `SHEETS_MAX`)."""
    if len(parts) > SHEETS_MAX:
        ctx.log.warn(f"{len(parts)} sheets: more than {SHEETS_MAX}, so the series keeps one transform and no sheet is listed", ctx.step)
        return 0
    sheets, records = plans
    placer = fullres.Placer(whole, size)
    collection = _collection(ctx, ctx.version.id)
    for index, (part, cell) in enumerate(zip(parts, fullres.cells(parts), strict=True)):
        fit = sheets.own.get(index)
        error = None if fit is None else whole_map_error_m(fit, placer)
        ctx.services.store.create(
            f"{collection}/{sheet_id(index)}", {**_document(part, index, cell, records.get(index), error), **stamp(ctx.now())}
        )
    ctx.log.info(f"{len(parts)} sheets listed{_worst(sheets, placer)}", ctx.step)
    return len(parts)


def _worst(sheets: SheetPlans, placer: fullres.Placer) -> str:
    """The five sheets the whole map is furthest off on, for the log; empty when no sheet has its own points."""
    worst = sorted(((whole_map_error_m(fit, placer) or 0.0, index) for index, fit in sheets.own.items()), reverse=True)[:5]
    named = ", ".join(f"{sheet_id(index)} {error:.0f} m" for error, index in worst)
    return f"; the whole map is furthest off on {named}" if named else ""
