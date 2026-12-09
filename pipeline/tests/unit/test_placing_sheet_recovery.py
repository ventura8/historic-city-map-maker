"""A parked archive series recovers its sheet list from the version's parts record (placing/owner.py, sheets_io.py)."""

from dataclasses import replace
from pathlib import Path

import numpy
import pytest
from hcm_pipeline.jobs import Done, StepFailedError, Waiting
from hcm_pipeline.placing import fullres
from hcm_pipeline.placing.stitched import STITCHED, Stitched, publish_stitched
from hcm_pipeline.steps.place import PlaceStep, recovery_requested

from tests.fakes.world import PipelineWorld
from tests.unit.test_placing_fullres import write
from tests.unit.test_placing_owner import SIZE, bounds, drawing, footprint, parked


def test_recover_sheets_from_the_workers_local_stitched_series(world: PipelineWorld, tmp_path: Path) -> None:
    ctx = parked(world, tmp_path, "affine", 8)
    ctx = replace(ctx, job=replace(ctx.job, params={**ctx.job.params, "listSheets": True}), version=replace(ctx.version, georef=None))
    width, height = SIZE
    box = (0, 0, width // 2, height)
    offsets = (("a.tif", 0), ("b.tif", width // 2))
    parts = [fullres.Part(tmp_path / name, box, fullres.affine(1, 0, left, 0, 1, 0)) for name, left in offsets]
    record = fullres.write_parts(tmp_path / "source.tif", parts, SIZE)
    ctx.publish(record, ctx.work_file(fullres.sidecar(Path(STITCHED)).name), "application/json")

    assert isinstance(PlaceStep().run(ctx), Waiting)
    sheet = world.store.get(f"{ctx.version_path()}/sheets/s0001")
    assert sheet is not None
    assert sheet["name"] == "b.tif"
    assert sheet["box"] == {"x": width / 4, "y": 0, "width": width / 4, "height": height / 2}


def test_an_unreadable_version_record_is_listed_again_from_the_stitched_series(world: PipelineWorld, tmp_path: Path) -> None:
    """The 1895-1899 plan (2026-12-09): the version kept a record nobody could read, so "Fit sheet by sheet" was refused."""
    ctx = parked(world, tmp_path, "affine", 8)
    ctx = replace(ctx, job=replace(ctx.job, params={**ctx.job.params, "listSheets": True}), version=replace(ctx.version, georef=None))
    bad = tmp_path / "bad.json"
    bad.write_text("not json")
    ctx.publish(bad, ctx.version_file(fullres.VERSION_RECORD), "application/json")
    width, height = SIZE
    box = (0, 0, width // 2, height)
    parts = [fullres.Part(tmp_path / n, box, fullres.affine(1, 0, x, 0, 1, 0)) for n, x in (("a.tif", 0), ("b.tif", width // 2))]
    record = fullres.write_parts(tmp_path / "source.tif", parts, SIZE)
    ctx.publish(record, ctx.work_file(fullres.sidecar(Path(STITCHED)).name), "application/json")

    assert isinstance(PlaceStep().run(ctx), Waiting)
    assert world.store.get(f"{ctx.version_path()}/sheets/s0001") is not None


def test_a_resumed_job_with_an_unreadable_record_is_not_listed_again(world: PipelineWorld, tmp_path: Path) -> None:
    ctx = parked(world, tmp_path, "affine", 8)
    params = {**ctx.job.params, "listSheets": True, "sheetsFrom": ctx.version.id}
    ctx = replace(ctx, job=replace(ctx.job, params=params))
    bad = tmp_path / "bad.json"
    bad.write_text("not json")
    ctx.publish(bad, ctx.version_file(fullres.VERSION_RECORD), "application/json")
    assert not recovery_requested(ctx)


def test_a_parked_series_uses_the_retained_parts_and_excludes_the_right_sheet(world: PipelineWorld, tmp_path: Path) -> None:
    ctx = parked(world, tmp_path, "affine", 8, keep_stitched=False)
    ctx = replace(ctx, job=replace(ctx.job, params={**ctx.job.params, "sheetsFrom": ctx.version.id}))
    size = (SIZE[0] // 2, SIZE[1] // 2)
    original = write(tmp_path / "source.tif", numpy.full((size[1], size[0]), 128, numpy.uint8))
    box = (0, 0, size[0] // 2, size[1])
    parts = [fullres.Part(original, box, fullres.affine(1, 0, offset, 0, 1, 0)) for offset in (0, box[2])]
    record = fullres.write_parts(tmp_path / "source-canvas.tif", parts, size)
    ctx.publish(record, ctx.version_file(fullres.VERSION_RECORD), "application/json")
    assert ctx.version.georef is not None
    world.store.create(f"{ctx.version_path()}/sheets/s0000", {"index": 0, "georef": ctx.version.georef.as_record()})
    world.store.create(f"{ctx.version_path()}/sheets/s0001", {"index": 1, "excluded": True})

    assert isinstance(PlaceStep().run(ctx), Done)
    left, _top, right, _bottom = bounds(ctx.local("warped.tif"))
    west, _north, east, _south = footprint(drawing())
    assert right - left < 0.7 * (east - west)


@pytest.mark.parametrize("with_scan", [False, True])
def test_sheet_recovery_refuses_a_missing_scan_or_layout(world: PipelineWorld, tmp_path: Path, with_scan: bool) -> None:
    ctx = parked(world, tmp_path, "affine", 8, keep_stitched=False)
    version = replace(ctx.version, georef=None, scan=ctx.version.scan if with_scan else None)
    ctx = replace(ctx, job=replace(ctx.job, params={**ctx.job.params, "listSheets": True}), version=version)
    with pytest.raises(StepFailedError, match=r"saved scan|no scan"):
        PlaceStep().run(ctx)
    assert not world.store.list_ids(f"{ctx.version_path()}/sheets")


def test_happy_path_the_stitched_picture_keeps_its_canvas_parts(world: PipelineWorld, tmp_path: Path) -> None:
    """Scenarios: S-P20-HAPPY-FULLRES"""
    ctx = parked(world, tmp_path, "affine", 8)
    canvas = write(tmp_path / "scratch" / "canvas.tif", numpy.full((40, 60), 200, numpy.uint8))
    parts = [fullres.Part(canvas, (0, 0, 30, 40), fullres.affine(1, 0, offset, 0, 1, 0)) for offset in (0, 30)]
    fullres.write_parts(canvas, parts, (60, 40))
    stitched = Stitched(numpy.full((40, 60), 200, numpy.uint8), "pieces", 2)

    publish_stitched(ctx, stitched, canvas=canvas)
    assert ctx.services.objects.stat(ctx.work_file(f"{STITCHED}{fullres.SUFFIX}")) is not None
    assert ctx.services.objects.stat(ctx.version_file("parts.json")) is not None
    sheet = ctx.services.store.get(f"{ctx.version_path()}/sheets/s0001")
    assert sheet is not None
    assert sheet["box"] == {"x": 30, "y": 0, "width": 30, "height": 40}
    publish_stitched(ctx, stitched, written=canvas)
    assert fullres.read_parts(tmp_path / "scratch" / STITCHED) is not None
    publish_stitched(ctx, stitched, canvas=tmp_path / "nothing.tif")
