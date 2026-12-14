"""Atlas stitched waiting pictures (docs/research/M22-help-calibrate.md §4.1)."""

from dataclasses import replace
from pathlib import Path

import httpx
import numpy
import pytest
from hcm_pipeline.jobs import JobContext, Waiting
from hcm_pipeline.placing import autoplace, fullres, native_canvas, stitched
from hcm_pipeline.placing.autostitch import Proposal
from hcm_pipeline.placing.quality import Quality
from hcm_pipeline.placing.raster_io import Pair, warp_by_pairs
from hcm_pipeline.placing.series import SeriesJob
from hcm_pipeline.raster import gdal
from hcm_pipeline.steps.place import PlaceStep

from tests.fakes.world import PipelineWorld, dig
from tests.synthetic.town import TownSpec, town_lines, write_map
from tests.unit.placing_support import originals, series_context
from tests.unit.test_placing_assemble import cut_pages, texture, town_map


def test_happy_path_an_atlas_that_does_not_place_itself_leaves_its_stitched_picture_with_the_pages_left_out(
    world: PipelineWorld, tmp_path: Path
) -> None:
    """Scenarios: S-P22-HAPPY-STITCHED-PREVIEW, S-P22-BAD-ATLAS-PAGES-APART, S-P22-HAPPY-GEOREF-SCAN"""
    # Another town's streets on the pages: no placement holds; one blank page joins nothing.
    names = [f"Atlas/{index}.tif" for index in range(1, 6)]
    ctx = series_context(world, tmp_path, names, {"class": "atlas", "encoding": "grey"}, lines=town_lines(TownSpec(seed=41)))
    (originals(ctx) / "Atlas").mkdir()
    page_images = [*cut_pages(town_map((1000, 1000)), 2, 2).values(), numpy.full((500, 500), 250, numpy.uint8)]
    for name, image in zip(names, page_images, strict=True):
        write_map(originals(ctx) / name, numpy.dstack([image] * 3), grey=True)

    assert isinstance(PlaceStep().run(ctx), Waiting)

    help_item = world.version()["help"]
    assert isinstance(help_item, dict)
    record = help_item["stitched"]
    assert isinstance(record, dict)
    # Laid out by its page numbers and seams (M20 §19); the blank page is told apart.
    assert record["method"] == "names"
    assert (record["parts"], record["joined"], record["leftOutCount"]) == (5, 4, 1)
    assert record["leftOut"] == [{"name": "5.tif", "reason": "blank"}]
    # Four 500 px pages: the seams' sub-pixel offsets may round the canvas up by a pixel, never more.
    assert (record["width"], record["height"]) == (pytest.approx(1000, abs=1), pytest.approx(1000, abs=1))
    assert str(record["previewPath"]).endswith("/stitched.jpg")
    assert str(record["previewPath"]) in world.gcs.objects
    # The georeferencer opens it like any frame: its scan and the city window's OpenStreetMap lines.
    version = world.version()
    scan, reference = version["scan"], version["reference"]
    assert isinstance(scan, dict)
    assert isinstance(reference, dict)
    assert (scan["width"], scan["height"]) == (record["width"], record["height"])
    assert str(scan["previewPath"]).endswith("/scan-preview.jpg")
    assert str(reference["osmPath"]) in world.gcs.objects


def test_happy_path_overlapping_atlas_pages_are_joined_by_their_overlaps(
    world: PipelineWorld, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenarios: S-P22-HAPPY-JOIN-QUALITY"""
    proposed = autoplace.proposed

    def doubtful(job: JobContext, series: SeriesJob) -> Proposal:
        return replace(proposed(job, series), quality=Quality(100.0, 0.4, 1.0, 0.0, "check"))

    # The older joins (M20 §19.6 step 4): the automatic layout is not sure, the overlaps place every page.
    monkeypatch.setattr(autoplace, "proposed", doubtful)
    whole = texture((900, 900))
    pages = [whole[0:500, 0:500], whole[0:500, 400:900], whole[400:900, 0:500], whole[400:900, 400:900]]
    names = [f"Atlas/{index}.tif" for index in range(1, 5)]
    ctx = series_context(world, tmp_path, names, {"class": "atlas", "encoding": "grey"}, lines=town_lines(TownSpec(seed=41)))
    for path, image in zip(names, pages, strict=True):
        (originals(ctx) / path).parent.mkdir(parents=True, exist_ok=True)
        write_map(originals(ctx) / path, numpy.dstack([image] * 3), grey=True)

    assert isinstance(PlaceStep().run(ctx), Waiting)

    help_item = world.version()["help"]
    assert isinstance(help_item, dict)
    record = help_item["stitched"]
    assert isinstance(record, dict)
    assert record["joined"] == 4
    assert record["joins"]["links"] == 3


def unexpected_request(request: httpx.Request) -> httpx.Response:
    raise AssertionError(f"Unexpected preview request to {request.url.host}")


def test_happy_path_a_preview_is_never_larger_than_the_georeferencers(world: PipelineWorld, tmp_path: Path) -> None:
    mounts = {
        world.gcs.base_url: httpx.WSGITransport(app=world.gcs.app),
        world.http.root_url: httpx.WSGITransport(app=world.http.app),
    }
    world.clients[0] = world.stack.enter_context(httpx.Client(mounts=mounts, transport=httpx.MockTransport(unexpected_request)))
    ctx = series_context(world, tmp_path, ["a.tif"], {"class": "single", "encoding": "grey"})
    record = stitched.publish_stitched(ctx, stitched.Stitched(numpy.full((10, 5000), 200, numpy.uint8), "single", 1, (), 2.0))

    assert record["previewScale"] == pytest.approx(stitched.PREVIEW_PX / 5000)
    assert record["metresPerPx"] == 2.0


def _pair(index: int, x: float, y: float) -> dict[str, object]:
    return {"id": f"j{index:03d}", "pixel": {"x": x, "y": y}, "geo": {"lat": 44.43, "lng": 26.1}, "enabled": True, "origin": "auto"}


def test_happy_path_a_long_single_scan_keeps_its_pixels_and_pairs(world: PipelineWorld, tmp_path: Path) -> None:
    """Scenarios: S-P22-HAPPY-PAIRS-IN-SCAN"""
    ctx = series_context(world, tmp_path, ["a.tif"], {"class": "single", "encoding": "grey"})
    size = (9000, 48)
    sheet = write_map(tmp_path / "original.tif", numpy.full((48, 9000, 3), 200, numpy.uint8), grey=True)
    ctx.update_version({"suggestions": {"pairs": [_pair(0, 8800.0, 40.0)]}})

    record = stitched.publish_single(ctx, sheet)
    assert (record["width"], record["height"]) == size
    assert fullres.size_of(ctx.local("scan.tif")) == fullres.size_of(ctx.local("stitched.tif")) == size
    assert dig(world.version(), "suggestions", "pairs") == [_pair(0, 8800.0, 40.0)]
    assert dig(world.version(), "scan", "width") == size[0]
    pairs = [Pair(x, y, x * 0.25, -y * 0.25) for x, y in ((0, 0), (9000, 0), (0, 48), (9000, 48))]
    source = ctx.local("scan.tif")
    plan = fullres.native_plan(source, pairs, False, True)
    assert fullres.size_of(warp_by_pairs(source, ctx.local("warped.tif"), plan)) == size


def test_native_canvas_reads_original_windows(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    pixels = numpy.tile(numpy.arange(9000, dtype=numpy.uint16).astype(numpy.uint8), (48, 1))
    source = write_map(tmp_path / "sheet.tif", numpy.dstack([pixels] * 3), grey=True)
    part = fullres.Part(source, (0, 0, 9000, 48), numpy.diag([0.25, 0.25, 1.0]))
    output = tmp_path / "canvas.tif"
    read = gdal.Band.ReadAsArray
    widths = []

    def bounded(band: gdal.Band, x: int, y: int, width: int, height: int) -> numpy.ndarray:
        widths.append(width)
        assert width <= native_canvas.WINDOW + 2
        return read(band, x, y, width, height)

    with monkeypatch.context() as patch:
        patch.setattr(gdal.Band, "ReadAsArray", bounded)
        assert native_canvas.render(output, fullres.Recorded((part,), (2250, 12)), False) == 4.0
    assert len(widths) > 2
    with gdal.Open(str(output)) as dataset:
        numpy.testing.assert_array_equal(dataset.GetRasterBand(1).ReadAsArray(), pixels)


def test_bad_path_a_suggested_pair_outside_the_scan_is_never_offered() -> None:
    """Scenarios: S-P22-BAD-PAIRS-OUTSIDE-SCAN"""
    suggested = {"tiles": {"matched": 3, "total": 3}, "pairs": [_pair(0, 9000.0, 10.0), _pair(1, -1.0, 5.0), _pair(2, 100.0, 50.0), "x"]}

    record = stitched.in_scan(suggested, 1.0, (8192, 6000))

    kept = record["pairs"]
    assert isinstance(kept, list)
    assert [pair["id"] for pair in kept] == ["j002"]
    assert record["tiles"] == {"matched": 1, "total": 3}
    assert stitched.in_scan({"pairs": "none"}, 1.0, (10, 10))["pairs"] == []
