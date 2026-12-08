"""M20 §24: per-sheet georeferencing of a composite (`placing/sheet_plan.py`, `placing/sheets_io.py`, `placing/fullres.py`,
`steps/warp.composite_originals`): each sheet warped through its own pairs, an excluded sheet left out, and the sheets listed for the
version with how far the whole map's transform puts each sheet's own pairs."""

from dataclasses import replace
from pathlib import Path

import numpy
import pytest
from hcm_pipeline.documents import ScanInfo
from hcm_pipeline.geo import to_mercator
from hcm_pipeline.jobs import Done, JobContext
from hcm_pipeline.placing import fullres, sheets_io
from hcm_pipeline.placing.owner import place_from_pairs
from hcm_pipeline.placing.raster_io import Pair, WarpPlan
from hcm_pipeline.placing.sheet_plan import SheetFit, SheetPlans
from hcm_pipeline.placing.stitched import STITCHED
from hcm_pipeline.raster import gdal
from hcm_pipeline.steps.warp import composite_originals

from tests.fakes.world import PipelineWorld
from tests.unit.test_placing_fullres import write
from tests.unit.test_placing_fullres_more import SCAN, corner_georef
from tests.unit.test_placing_original import regeoref

BASE = "ar-mwqyrtp8-bucuresti-harta-1969"
SHIFT_DEG = 7.8e-4


def _halves(world: PipelineWorld, tmp_path: Path) -> tuple[JobContext, Path]:
    """A regeoref of a two-sheet composite (the left and right halves of one original), rendering the sheets of `BASE`."""
    ctx, _scan = regeoref(world, tmp_path, sheets=2)
    ctx.local("x").parent.mkdir(parents=True, exist_ok=True)
    image = numpy.full((SCAN[1], SCAN[0]), 255, numpy.uint8)
    image[:, ::2] = 0
    original = write(tmp_path / "original.tif", image)
    scan = write(ctx.local("scan.tif"), image)
    half = SCAN[0] // 2
    parts = [fullres.Part(original, (0, 0, half, SCAN[1]), numpy.eye(3)), fullres.Part(original, (half, 0, SCAN[0], SCAN[1]), numpy.eye(3))]
    kept = fullres.write_parts(tmp_path / "canvas.tif", parts, SCAN)
    ctx.publish(kept, ctx.version_file(fullres.VERSION_RECORD), "application/json")
    world.store.update(world.version_path(), {"output": {"maxzoom": 19}})
    return replace(ctx, job=replace(ctx.job, params={**ctx.job.params, "sheetsFrom": BASE})), scan


def _own_georef(shift: float) -> dict[str, object]:
    """The right half's own pairs: the corner fit's places moved `shift` degrees east."""
    corners = [(SCAN[0] / 2, 0.0), (SCAN[0], 0.0), (SCAN[0], SCAN[1]), (SCAN[0] / 2, SCAN[1])]
    gcps = [
        {
            "id": f"g{i}",
            "pixel": {"x": x, "y": y},
            "geo": {"lat": 44.4 - y * 1e-5, "lng": 26.1 + x * 1e-5 + shift},
            "enabled": True,
            "origin": "manual",
        }
        for i, (x, y) in enumerate(corners)
    ]
    return {"method": "gcps", "transform": "affine", "gcps": gcps}


def _seed(world: PipelineWorld, ctx: JobContext, index: int, **fields: object) -> None:
    box = {"x": 0, "y": 0, "width": 1, "height": 1}
    world.store.create(f"{ctx.version_path(BASE)}/sheets/{sheets_io.sheet_id(index)}", {"index": index, "name": "p", "box": box, **fields})


def _without_sheets(ctx: JobContext) -> dict[str, object]:
    return {key: value for key, value in ctx.job.params.items() if key != "sheetsFrom"}


def _plain_width(ctx: JobContext, scan: Path) -> int:
    """The width the whole map's transform renders the same composite at (no `sheetsFrom`)."""
    plain = composite_originals(replace(ctx, job=replace(ctx.job, params=_without_sheets(ctx))), scan, corner_georef())
    assert plain is not None
    return _width(plain)


def _width(path: Path) -> int:
    dataset = gdal.Open(str(path))
    width = int(dataset.RasterXSize)
    dataset.Close()
    return width


def test_happy_path_each_sheet_is_warped_through_its_own_pairs_and_listed(world: PipelineWorld, tmp_path: Path) -> None:
    """Scenarios: S-P20-HAPPY-SHEET-TRANSFORMS"""
    ctx, scan = _halves(world, tmp_path)
    _seed(world, ctx, 1, georef=_own_georef(SHIFT_DEG))
    plain = _plain_width(ctx, scan)

    warped = composite_originals(ctx, scan, corner_georef())

    assert warped is not None
    # The right half moved east on its own: the output is wider than the whole map's.
    assert _width(warped) > plain
    measured = world.version()["georef"]
    assert isinstance(measured, dict)
    assert measured["checkpointKind"] == "leave-one-out"
    assert measured["checkpointCount"] == 6
    # Six controls on three columns: the endpoints miss by 2/5 of the shift, the middle column by 1/2.
    assert measured["checkpointRmseM"] == pytest.approx(27.0, abs=0.2)
    listed = world.store.list_ids(f"{ctx.version_path(ctx.version.id)}/sheets")
    assert listed == ["s0000", "s0001"]
    right = world.store.get(f"{ctx.version_path(ctx.version.id)}/sheets/s0001") or {}
    assert right["georef"] == _own_georef(SHIFT_DEG)
    assert float(str(right["wholeMapErrorM"])) == pytest.approx(SHIFT_DEG * 111320 * 0.713, rel=0.05)
    assert right["box"] == {"x": SCAN[0] / 2, "y": 0.0, "width": SCAN[0] / 2, "height": float(SCAN[1])}
    assert any("1 with their own points" in line for line in world.log_lines())
    assert any("furthest off on s0001" in line for line in world.log_lines())


def test_resumed_archive_records_joined_checks_in_both_reports(world: PipelineWorld, tmp_path: Path) -> None:
    """Scenarios: S-P20-HAPPY-SHEET-TRANSFORMS"""
    ctx, scan = _halves(world, tmp_path)
    _seed(world, ctx, 1, georef=_own_georef(SHIFT_DEG))
    stitched = ctx.local(STITCHED)
    scan.rename(stitched)
    ctx.stage(ctx.version_file(fullres.VERSION_RECORD), fullres.sidecar(stitched).name)
    info = ScanInfo("scan.tif", *SCAN, "0" * 64, "preview", 1.0)
    job = replace(ctx.job, type="archive-series", params={**ctx.job.params, "class": "grid"})
    ctx = replace(ctx, job=job, version=replace(ctx.version, scan=info))

    assert isinstance(place_from_pairs(ctx, corner_georef()), Done)
    for field in ("georef", "archive"):
        measured = world.version()[field]
        assert isinstance(measured, dict)
        assert measured["checkpointRmseM"] == pytest.approx(27.0, abs=0.2)
        assert measured["checkpointCount"] == 6


def test_happy_path_an_excluded_sheet_is_left_out(world: PipelineWorld, tmp_path: Path) -> None:
    """Scenarios: S-P20-HAPPY-SHEET-TRANSFORMS"""
    ctx, scan = _halves(world, tmp_path)
    _seed(world, ctx, 1, excluded=True)
    plain = _plain_width(ctx, scan)

    warped = composite_originals(ctx, scan, corner_georef())

    assert warped is not None
    assert _width(warped) < plain * 0.75
    measured = world.version()["georef"]
    assert isinstance(measured, dict)
    assert measured["checkpointCount"] == 0
    assert "checkpointRmseM" not in measured
    assert "checkpointKind" not in measured
    assert (world.store.get(f"{ctx.version_path(ctx.version.id)}/sheets/s0001") or {})["excluded"] is True


def test_bad_path_unreadable_sheets_keep_the_whole_map_and_too_many_list_none(world: PipelineWorld, tmp_path: Path) -> None:
    """Scenarios: S-P20-BAD-SHEET-TRANSFORMS"""
    ctx, _scan = _halves(world, tmp_path)
    _seed(world, ctx, 0, georef={"method": "gcps"})
    world.store.create(f"{ctx.version_path(BASE)}/sheets/s0009", {"name": "no index"})

    plans, records = sheets_io.read_sheets(ctx)

    assert plans == SheetPlans({}, frozenset())
    assert list(records) == [0]
    plan = WarpPlan([Pair(0, 0, 0, 0)], 1.0)
    many = [fullres.Part(Path("a.tif"), (0, 0, 1, 1), numpy.eye(3))] * (sheets_io.SHEETS_MAX + 1)
    assert sheets_io.write_sheets(ctx, many, plan, SCAN, (plans, records)) == 0
    assert any("keeps one transform" in line for line in world.log_lines())
    assert sheets_io.read_sheets(replace(ctx, job=replace(ctx.job, params=_without_sheets(ctx)))) == (SheetPlans(), {})


def test_bad_path_no_parts_record_lists_no_sheets(world: PipelineWorld, tmp_path: Path) -> None:
    """Scenarios: S-P20-BAD-SHEET-TRANSFORMS"""
    ctx, scan = _halves(world, tmp_path)
    write(scan, numpy.zeros((10, 10), numpy.uint8))

    assert composite_originals(ctx, scan, corner_georef()) is not None
    assert world.store.list_ids(f"{ctx.version_path(ctx.version.id)}/sheets") == []
    assert any("its sheets cannot be listed" in line for line in world.log_lines())


def test_sheet_fit_orders_and_whole_map_error() -> None:
    assert SheetFit((), "tps").tps
    assert SheetFit((), "poly2").order == 2
    assert SheetFit((), "unknown").order == 1
    assert not SheetPlans(excluded=frozenset({3})).keeps(3)
    mx, my = to_mercator(26.1, 44.4)
    placer = fullres.Placer(WarpPlan([Pair(0, 0, mx, my), Pair(10, 0, mx + 10, my), Pair(0, 10, mx, my - 10)], 1.0), (10, 10))
    assert sheets_io.whole_map_error_m(SheetFit((), "affine"), placer) is None
    assert sheets_io.whole_map_error_m(SheetFit((Pair(0, 0, mx, my),), "affine"), placer) == pytest.approx(0.0, abs=1e-6)
