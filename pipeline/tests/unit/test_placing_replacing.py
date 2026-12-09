"""A replacing version seeded from the live version's pairs, and the replacing guard (`placing/replacing.py`, `replace_guard.py`)."""

from dataclasses import replace
from pathlib import Path
from types import SimpleNamespace

import cv2
import numpy
import pytest
from hcm_pipeline.documents import GeorefInfo, ScanInfo
from hcm_pipeline.geo import MercatorBox, to_lnglat
from hcm_pipeline.georef.transforms import Gcp
from hcm_pipeline.jobs import CancelledRunError, Done, JobContext, Waiting
from hcm_pipeline.objects import GcsObjectStore, ObjectInfo
from hcm_pipeline.placing import replacing
from hcm_pipeline.placing.replace_guard import FAR_NOTE, OFF_PLACE, SIZE_NOTE, guard_note, live_box, off_by, raster_box
from hcm_pipeline.raster import gdal
from hcm_pipeline.steps.place import PlaceStep
from hcm_pipeline.worker.api import WorkerApiError

from tests.fakes.world import CITY, LAYER_ID, PipelineWorld
from tests.synthetic.town import Drawing, draw_map, placement, town_lines, write_map
from tests.unit.placing_support import originals, series_context

SIZE = (1100, 1000)
HALF = 0.5
SPOTS = ((100, 120), (950, 90), (1000, 880), (140, 900), (560, 480), (300, 600), (800, 400), (620, 820), (450, 200), (200, 380))
PARAMS = {"class": "single", "encoding": "grey", "maxzoom": 15}
LIVE = "v-live-0001"
TOLERANCE_M = 15.0
BUFTEA_M = 15_000.0


def drawing() -> Drawing:
    return Drawing(placement(5.2, 3.0, (550, 500)), SIZE, "grey", street_px=5, margin_px=40)


def place_of(found: Drawing, column: float, row: float) -> tuple[float, float]:
    linear, shift = found.matrix[:, :2], found.matrix[:, 2]
    mx, my = numpy.linalg.solve(linear, numpy.array([column, row]) - shift)
    return float(mx), float(my)


def footprint(found: Drawing, shift_m: float = 0.0) -> MercatorBox:
    corners = [place_of(found, column, row) for column in (0, SIZE[0]) for row in (0, SIZE[1])]
    xs, ys = [corner[0] + shift_m for corner in corners], [corner[1] for corner in corners]
    return MercatorBox(min(xs), min(ys), max(xs), max(ys))


def live_gcps(found: Drawing) -> tuple[Gcp, ...]:
    """The live version's accepted pairs, placed on its half-size scan."""
    gcps = []
    for index, (x, y) in enumerate(SPOTS):
        lng, lat = to_lnglat(*place_of(found, x, y))
        gcps.append(Gcp(f"p{index}", x * HALF, y * HALF, lat, lng))
    return tuple(gcps)


def with_live(world: PipelineWorld, ctx: JobContext, tmp_path: Path, pairs: bool = True, shift_m: float = 0.0) -> None:
    """The layer's live version: its half-size scan, its pairs (or none) and its footprint (moved east by `shift_m`)."""
    image = draw_map(town_lines(), drawing())[:: int(1 / HALF), :: int(1 / HALF)]
    scan = ctx.publish(write_map(tmp_path / "live.tif", image, grey=True), f"cities/{CITY}/layers/{LAYER_ID}/{LIVE}/scan.tif", "image/tiff")
    info = ScanInfo(scan.path, SIZE[0] // 2, SIZE[1] // 2, "0" * 64, scan.path, 1.0)
    record: dict[str, object] = {**world.version(), "state": "published", "scan": info.as_record()}
    record["output"] = {"bounds": footprint(drawing(), shift_m).bounds().as_record()}
    if pairs:
        record["georef"] = GeorefInfo("gcps", "affine", live_gcps(drawing())).as_record()
    world.store.seed(world.version_path(LIVE), record)
    world.store.seed(f"cities/{CITY}/layers/{LAYER_ID}", {"currentVersion": LIVE})


def sharper(ctx: JobContext, name: str, crop_px: int = 0) -> None:
    """The new, full-size scan of the same map in the archive (its left `crop_px` columns cut off)."""
    target = originals(ctx) / name
    target.parent.mkdir(parents=True, exist_ok=True)
    write_map(target, draw_map(town_lines(), drawing())[:, crop_px:], grey=True)


def test_size_ratio_scales_pixels_and_keeps_places() -> None:
    gcps = (Gcp("a", 10, 20, 44.4, 26.1, residual_m=3.0),)
    moved = replacing.scaled(gcps, (550, 500), (1100, 1000))
    assert (moved[0].x, moved[0].y, moved[0].lat, moved[0].lng, moved[0].residual_m) == (20.0, 40.0, 44.4, 26.1, None)
    assert replacing.same_aspect((550, 500), (1100, 1000))
    assert replacing.same_aspect((1000, 1000), (1005, 1000))
    assert not replacing.same_aspect((1100, 1000), (1040, 1000))


def test_image_match_finds_the_crop_and_scale_between_two_scans() -> None:
    image = numpy.asarray(draw_map(town_lines(), drawing())[:, :, 0], numpy.uint8)
    old = numpy.ascontiguousarray(image[::2, ::2], numpy.uint8)
    new = numpy.ascontiguousarray(image[:, 60:], numpy.uint8)
    matrix = replacing.image_match(old, new)
    assert matrix is not None
    x, y = matrix @ numpy.array([300.0, 200.0, 1.0])
    assert abs(x - (600 - 60)) < 3
    assert abs(y - 400) < 3


def test_bad_path_image_match_refuses_pictures_with_nothing_in_common() -> None:
    blank = numpy.full((400, 400), 200, numpy.uint8)
    noise = numpy.random.default_rng(3).integers(0, 255, (400, 400), dtype=numpy.uint8)
    assert replacing.image_match(blank, noise) is None
    blurred = numpy.asarray(cv2.GaussianBlur(noise, (0, 0), 6), numpy.uint8)
    assert replacing.image_match(blurred, numpy.ascontiguousarray(numpy.flipud(noise), numpy.uint8)) is None


def test_guard_measures_the_centre_and_the_area() -> None:
    live = footprint(drawing())
    assert off_by(live, live) is None
    far = off_by(footprint(drawing(), BUFTEA_M), live)
    assert far is not None
    assert far.startswith(FAR_NOTE.split("{", 1)[0])
    double = MercatorBox(live.left, live.bottom, live.right + live.width, live.top)
    larger = off_by(MercatorBox(double.left - live.width / 2, double.bottom, double.right - live.width / 2, double.top), live)
    assert larger is not None
    assert larger.startswith(SIZE_NOTE.split("{", 1)[0])
    assert live_box({}) is None
    assert live_box({"output": {"bounds": {"west": 2, "south": 1, "east": 1, "north": 2}}}) is None


def test_happy_path_a_sharper_scan_is_placed_from_the_live_versions_pairs(world: PipelineWorld, tmp_path: Path) -> None:
    """Scenarios: S-P20-HAPPY-REPLACE-SEEDED"""
    ctx = series_context(world, tmp_path, ["Harti/plan 1911 mare.tif"], PARAMS)
    sharper(ctx, "Harti/plan 1911 mare.tif")
    with_live(world, ctx, tmp_path)

    result = PlaceStep().run(ctx)

    assert isinstance(result, Done)
    box, want = raster_box(tmp_path / "scratch" / "warped.tif"), footprint(drawing())
    for got, expected in zip((box.left, box.bottom, box.right, box.top), (want.left, want.bottom, want.right, want.top), strict=True):
        assert abs(got - expected) < TOLERANCE_M
    version = world.version()
    report, georef = version["archive"], version["georef"]
    assert isinstance(report, dict)
    assert isinstance(georef, dict)
    # `gcps` never publishes itself (`functions/src/imagery/approval.ts`): the owner approves it.
    assert (report["method"], georef["method"], len(georef["gcps"])) == ("gcps", "gcps", len(SPOTS))
    assert report["checkpointRmseM"] < 1.0
    assert isinstance(version["scan"], dict)
    assert version["scan"]["width"] == SIZE[0]


def test_happy_path_a_cropped_scan_is_seeded_by_the_image_match(world: PipelineWorld, tmp_path: Path) -> None:
    """Scenarios: S-P20-HAPPY-REPLACE-SEEDED"""
    ctx = series_context(world, tmp_path, ["Harti/plan taiat.tif"], PARAMS)
    sharper(ctx, "Harti/plan taiat.tif", crop_px=60)
    with_live(world, ctx, tmp_path)

    assert isinstance(PlaceStep().run(ctx), Done)
    georef = world.version()["georef"]
    assert isinstance(georef, dict)
    first = georef["gcps"][0]
    assert abs(first["pixel"]["x"] - (SPOTS[0][0] - 60)) < 3
    assert abs(first["pixel"]["y"] - SPOTS[0][1]) < 3


def test_bad_path_seeded_pairs_that_land_away_from_the_live_map_wait_for_points(world: PipelineWorld, tmp_path: Path) -> None:
    """Scenarios: S-P20-BAD-REPLACE-OFF-PLACE"""
    ctx = series_context(world, tmp_path, ["Harti/plan.tif"], PARAMS)
    sharper(ctx, "Harti/plan.tif")
    with_live(world, ctx, tmp_path, shift_m=BUFTEA_M)

    result = PlaceStep().run(ctx)

    assert result == Waiting("awaiting_gcps", "gcps", replacing.NOTHING_LANDS)
    version = world.version()
    assert version["state"] == "needs_gcps"
    assert "archive" not in version
    assert isinstance(version["help"], dict)
    assert version["help"]["reason"] == OFF_PLACE
    assert isinstance(version["scan"], dict)
    assert not (tmp_path / "scratch" / "warped.tif").exists()


def jittered(gcps: tuple[Gcp, ...], *_: object) -> tuple[Gcp, ...]:
    """Pairs scrambled in place: each pixel pushed 90 px along x, alternately left and right (the footprint stays, the residuals do not)."""
    return tuple(replace(gcp, x=gcp.x + (90.0 if index % 2 else -90.0), residual_m=None) for index, gcp in enumerate(gcps))


def test_bad_path_seeded_pairs_that_land_in_place_but_fit_badly_are_refused(
    world: PipelineWorld, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenarios: S-P20-BAD-REPLACE-SEED-WORSE"""
    ctx = series_context(world, tmp_path, ["Harti/plan.tif"], PARAMS)
    sharper(ctx, "Harti/plan.tif")
    with_live(world, ctx, tmp_path)
    scale, move = replacing.scaled, replacing.moved
    monkeypatch.setattr(replacing, "scaled", lambda gcps, old, new: jittered(scale(gcps, old, new)))
    monkeypatch.setattr(replacing, "moved", lambda gcps, matrix: jittered(move(gcps, matrix)))

    result = PlaceStep().run(ctx)

    assert result == Waiting("awaiting_gcps", "gcps", replacing.NOTHING_LANDS)
    version = world.version()
    assert version["state"] == "needs_gcps"
    assert isinstance(version["help"], dict)
    assert version["help"]["reason"] == OFF_PLACE
    assert any("refused" in line and "version v-live-0001" in line for line in world.log_lines())


def test_bad_path_an_automatic_placement_far_from_the_live_map_is_not_offered(world: PipelineWorld, tmp_path: Path) -> None:
    """Scenarios: S-P20-BAD-REPLACE-OFF-PLACE"""
    # The live version has no pairs to seed from: the drawn map is matched by its streets, then the guard measures where it landed.
    ctx = series_context(world, tmp_path, ["Harti/plan.tif"], PARAMS)
    sharper(ctx, "Harti/plan.tif")
    with_live(world, ctx, tmp_path, pairs=False, shift_m=BUFTEA_M)

    result = PlaceStep().run(ctx)

    assert isinstance(result, Waiting)
    version = world.version()
    assert isinstance(version["help"], dict)
    assert (version["help"]["reason"], version["state"]) == (OFF_PLACE, "needs_gcps")
    assert str(version["help"]["note"]).startswith(FAR_NOTE.split("{", 1)[0])
    assert "archive" not in version


def test_happy_path_a_new_layer_or_an_unplaced_live_version_seeds_nothing(world: PipelineWorld, tmp_path: Path) -> None:
    ctx = series_context(world, tmp_path, ["Harti/plan.tif"], PARAMS)
    sharper(ctx, "Harti/plan.tif")
    assert replacing.seed(ctx) is None
    assert guard_note(ctx, footprint(drawing())) is None
    with_live(world, ctx, tmp_path, pairs=False)
    assert replacing.seed(ctx) is None
    assert guard_note(ctx, footprint(drawing())) is None
    assert replacing.seed(replace(ctx, job=replace(ctx.job, params={**ctx.job.params, "class": "grid"}))) is None
    world.store.seed(world.version_path(LIVE), {"state": "nonsense"})
    assert replacing.replaced_of(ctx) is None
    assert guard_note(ctx, footprint(drawing())) is None
    world.store.seed(f"cities/{CITY}/layers/{LAYER_ID}", {"currentVersion": ctx.version.id})
    assert replacing.replaced_of(ctx) is None


def refuse_live_scan(monkeypatch: pytest.MonkeyPatch, error: Exception) -> None:
    """Every download of the live version's scan fails with `error` (live 2026-12-06: the worker's signed-URL callable refused it)."""
    download = GcsObjectStore.download_file

    def refusing(store: GcsObjectStore, object_path: str, local: Path) -> ObjectInfo:
        if f"/{LIVE}/" in object_path:
            raise error
        return download(store, object_path, local)

    monkeypatch.setattr(GcsObjectStore, "download_file", refusing)


def test_bad_path_a_live_scan_that_cannot_be_read_falls_back_to_the_placer(
    world: PipelineWorld, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenarios: S-P20-BAD-REPLACE-SEED-UNREADABLE"""
    # A cropped scan: the size ratio does not apply, so the image match must read the live version's scan, which is refused.
    ctx = series_context(world, tmp_path, ["Harti/plan taiat.tif"], PARAMS)
    sharper(ctx, "Harti/plan taiat.tif", crop_px=60)
    with_live(world, ctx, tmp_path)
    refuse_live_scan(monkeypatch, WorkerApiError("apiError.worker.refused", "not one of the job's objects"))

    assert replacing.seed(ctx) is None
    result = PlaceStep().run(ctx)

    assert isinstance(result, (Done, Waiting))
    warned = [line for line in world.log_lines() if LIVE in line]
    assert warned
    assert "WorkerApiError" in warned[0]
    assert "apiError.worker.refused" in warned[0]


def test_bad_path_a_stop_while_reading_the_live_scan_still_stops_the_run(
    world: PipelineWorld, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    ctx = series_context(world, tmp_path, ["Harti/plan taiat.tif"], PARAMS)
    sharper(ctx, "Harti/plan taiat.tif", crop_px=60)
    with_live(world, ctx, tmp_path)
    refuse_live_scan(monkeypatch, CancelledRunError("cancelled"))

    with pytest.raises(CancelledRunError):
        replacing.seed(ctx)


def test_raster_box_reads_a_north_up_footprint(tmp_path: Path) -> None:
    path = tmp_path / "w.tif"
    driver = gdal.GetDriverByName("GTiff")
    assert driver is not None
    dataset = driver.Create(str(path), 10, 20, 1, gdal.GDT_Byte)
    dataset.SetGeoTransform((100.0, 2.0, 0.0, 500.0, 0.0, -3.0))
    dataset.Close()
    box = raster_box(path)
    assert (box.left, box.bottom, box.right, box.top) == (100.0, 440.0, 120.0, 500.0)


def landing_of(world: PipelineWorld, tmp_path: Path, live: tuple[Gcp, ...], box: MercatorBox | None) -> object:
    """`_landing` of the seeded pairs of the live drawing (scaled to the full size) against a live version with `live` pairs."""
    ctx = series_context(world, tmp_path, ["Harti/plan.tif"], PARAMS)
    info = ScanInfo("scan.tif", SIZE[0] // 2, SIZE[1] // 2, "0" * 64, "scan.tif", 1.0)
    replaced = replacing.Replaced(LIVE, GeorefInfo("gcps", "affine", live), info, box)
    seeded = replacing.scaled(live_gcps(drawing()), (SIZE[0] // 2, SIZE[1] // 2), SIZE)
    return replacing._landing(ctx, replaced, tuple(seeded), SIZE)


def test_happy_path_a_live_version_without_a_footprint_accepts_consistent_pairs(world: PipelineWorld, tmp_path: Path) -> None:
    """Scenarios: S-P20-HAPPY-REPLACE-SEEDED"""
    assert landing_of(world, tmp_path, live_gcps(drawing()), None) is not None


def test_happy_path_a_live_fit_that_cannot_be_made_does_not_block_the_seeded_pairs(world: PipelineWorld, tmp_path: Path) -> None:
    """Scenarios: S-P20-HAPPY-REPLACE-SEEDED"""
    same = tuple(replace(gcp, x=10.0, y=10.0) for gcp in live_gcps(drawing()))
    assert landing_of(world, tmp_path, same, None) is not None


def test_bad_path_a_match_whose_ransac_finds_no_model_is_none(monkeypatch: pytest.MonkeyPatch) -> None:
    many = numpy.zeros((replacing.MATCH_MIN_INLIERS, 2), numpy.float32)
    monkeypatch.setattr(replacing, "_seen", lambda image: image)
    monkeypatch.setattr(replacing, "_pairs", lambda old, new: (many, many))
    monkeypatch.setattr(cv2, "estimateAffinePartial2D", lambda *args, **kwargs: (None, numpy.zeros(len(many))))
    picture = numpy.zeros((8, 8), numpy.uint8)
    assert replacing.image_match(picture, picture) is None


def test_bad_path_matched_scans_with_nothing_in_common_are_none(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setattr(replacing, "read_working", lambda path, max_px: SimpleNamespace(image=path, scale=1.0))
    monkeypatch.setattr(replacing, "image_match", lambda old, new: None)
    assert replacing.matched(tmp_path / "old.tif", tmp_path / "new.tif") is None


def _live(width: int, height: int) -> replacing.Replaced:
    info = ScanInfo("scan.tif", width, height, "0" * 64, "scan.tif", 1.0)
    return replacing.Replaced(LIVE, GeorefInfo("gcps", "affine", live_gcps(drawing())), info, None)


def test_bad_path_another_aspect_without_a_match_offers_no_candidate(
    world: PipelineWorld, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    ctx = series_context(world, tmp_path, ["Harti/plan.tif"], PARAMS)
    monkeypatch.setattr(replacing, "scan_size", lambda path: (2000, 1000))
    monkeypatch.setattr(replacing, "_match", lambda ctx, replaced, path: None)
    assert list(replacing.candidates(ctx, _live(1000, 1000), tmp_path / "new.tif")) == []


def test_bad_path_seeded_pairs_that_make_no_fit_do_not_land(world: PipelineWorld, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    ctx = series_context(world, tmp_path, ["Harti/plan.tif"], PARAMS)
    monkeypatch.setattr(replacing, "fit", lambda transform, gcps: None)
    assert replacing._landing(ctx, _live(*SIZE), (), SIZE) is None
