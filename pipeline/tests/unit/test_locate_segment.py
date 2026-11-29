"""`locate` on a long Corona or KH-7 film: the city segment cut by footprint and texture, and the frames it fails (georef/strip_crop.py)."""

from pathlib import Path
from typing import Final

import numpy
import pytest
from hcm_pipeline.calibrate.chain import Found, FrameSearch
from hcm_pipeline.contract import SENSOR_SPECS, Errors
from hcm_pipeline.documents import Scene, Version
from hcm_pipeline.frames import FRAME_JSON, FRAME_PREVIEW, FrameLayout, Placement
from hcm_pipeline.geo import Grid
from hcm_pipeline.georef.corners import Frame, around, plausible
from hcm_pipeline.joblog import JobLog
from hcm_pipeline.jobs import Done, JobContext, RunFlags, StepFailedError
from hcm_pipeline.log import get_logger
from hcm_pipeline.model import Job
from hcm_pipeline.rasters import GeoTiff, write_geotiff
from hcm_pipeline.steps import locate
from hcm_pipeline.steps.common import city_window
from hcm_pipeline.steps.locate import LocateStep, SegmentReader, film_limits, inside_film

from tests.contracts_loader import record, records
from tests.fakes.world import CITY, ENTITY_ID, JOB_ID, PipelineWorld

SEGMENT: Final = f"work/{CITY}/{JOB_ID}/segment-0.tif"
# A strip four times as long as it is high (a strip from `MIN_ASPECT` = 3), and a frame that is none.
STRIP: Final = (1200, 300)
FRAME: Final = (600, 300)
# A frame camera with no half angle: its crops reach the whole film.
FRAME_SENSOR: Final = "KH-9-mapping"
NOTHING: Final = Found(None, "none", None, (0, 0), None, ())


def _textured(size: tuple[int, int]) -> numpy.ndarray:
    pixels = numpy.random.default_rng(5).integers(0, 255, (size[1], size[0]), dtype=numpy.uint8)
    pixels[:, : size[0] // 2] = 128
    return pixels


def _flat(size: tuple[int, int]) -> numpy.ndarray:
    return numpy.full((size[1], size[0]), 128, numpy.uint8)


def _context(world: PipelineWorld, workdir: Path, film: numpy.ndarray, scene: dict[str, object] | None = None) -> JobContext:
    """The job after `stitch`: one segment, its preview at full size and `frame.json`; the scene record as harvested, or `scene`."""
    world.seed_import()
    if scene is not None:
        world.store.seed(f"cities/{CITY}/usgsScenes/{ENTITY_ID}", scene)
    height, width = film.shape
    local = write_geotiff(workdir / "film.tif", GeoTiff([film]))
    world.gcs.put(SEGMENT, local.read_bytes())
    world.gcs.put(f"work/{CITY}/{JOB_ID}/{FRAME_PREVIEW}", local.read_bytes())
    layout = FrameLayout(width, height, 1, (Placement(SEGMENT, 0, 0, width, height),))
    world.gcs.put(f"work/{CITY}/{JOB_ID}/{FRAME_JSON}", layout.to_json().encode())
    log = JobLog(world.store, f"{world.job_path()}/logs", world.clock, get_logger("test"))
    job, version = Job.of(JOB_ID, world.job()), Version.of(JOB_ID, world.version())
    return JobContext(world.config, world.services(), job, version, workdir / "run", RunFlags(), log)


def _scene_without(world: PipelineWorld, *fields: str) -> dict[str, object]:
    world.seed_scene()
    found = world.store.get(f"cities/{CITY}/usgsScenes/{ENTITY_ID}")
    assert found is not None
    return {key: value for key, value in found.items() if key not in fields}


def _scan(world: PipelineWorld) -> dict[str, object]:
    return record(world.version()["scan"])


def test_happy_path_a_strip_with_no_footprint_is_cut_where_its_film_shows_the_most(world: PipelineWorld, tmp_path: Path) -> None:
    ctx = _context(world, tmp_path, _textured(STRIP), _scene_without(world, "footprint", "corners"))

    assert isinstance(LocateStep().run(ctx), Done)

    scan = _scan(world)
    # A window as wide as the film is high and half as high, with a tenth more on every side where the film has it.
    assert int(str(scan["width"])) in range(300, 361)
    assert int(str(scan["height"])) in range(150, 181)
    assert record(world.version()["calibration"])["how"] == "none"
    assert "georef" not in world.version()
    assert any("city segment (" in line and "missing footprint, preview texture density" in line for line in world.log_lines())
    assert not any("delivery deleted" in line or "is deleted" in line for line in world.log_lines())


def test_bad_path_a_city_segment_over_the_scan_limit_keeps_the_whole_film(
    world: PipelineWorld, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(locate, "MAX_SCAN_PIXELS", 100)
    ctx = _context(world, tmp_path, _textured(STRIP), _scene_without(world, "footprint", "corners"))

    assert isinstance(LocateStep().run(ctx), Done)

    assert (_scan(world)["width"], _scan(world)["height"]) == STRIP
    assert any("exceeds the scan size limit; keeping the whole preview" in line for line in world.log_lines())
    assert any("the whole frame is the scan" in line for line in world.log_lines())


def test_bad_path_a_strip_with_no_footprint_and_no_texture_is_offered_whole(world: PipelineWorld, tmp_path: Path) -> None:
    ctx = _context(world, tmp_path, _flat(STRIP), _scene_without(world, "footprint", "corners"))

    assert isinstance(LocateStep().run(ctx), Done)

    assert (_scan(world)["width"], _scan(world)["height"]) == STRIP
    assert record(world.version()["calibration"]) == {"how": "none", "refusal": "no-votes"}
    assert not any("city segment" in line for line in world.log_lines())


def test_bad_path_a_frame_that_is_no_strip_with_no_footprint_is_not_the_city(world: PipelineWorld, tmp_path: Path) -> None:
    ctx = _context(world, tmp_path, _textured(FRAME), _scene_without(world, "footprint", "corners"))

    with pytest.raises(StepFailedError) as failed:
        LocateStep().run(ctx)

    assert failed.value.code == Errors.CITY_NOT_FOUND
    assert "no geographic footprint" in str(failed.value)


def test_bad_path_a_strip_whose_corners_lie_far_from_the_city_is_not_the_city(world: PipelineWorld, tmp_path: Path) -> None:
    scene = _scene_without(world, "footprint")
    corners = record(scene["corners"])
    # A degree north of the city: no window reaches it, and the footprint (its corners) misses it under every orientation.
    scene["corners"] = {key: {**record(value), "lat": float(str(record(value)["lat"])) + 1.0} for key, value in corners.items()}
    ctx = _context(world, tmp_path, _textured(STRIP), scene)

    with pytest.raises(StepFailedError) as failed:
        LocateStep().run(ctx)

    assert failed.value.code == Errors.CITY_NOT_FOUND
    assert "the footprint misses the city under every orientation" in str(failed.value)


def _search(ctx: JobContext, film: numpy.ndarray, orientations: bool, searched: tuple[int, int, int]) -> FrameSearch:
    """A frame camera's search of `searched` (up to this column, up to this row, from this column), with the orientations the
    harvested scene's corners give, or none."""
    window = city_window(ctx)
    scene = ctx.read(f"cities/{CITY}/usgsScenes/{ENTITY_ID}")
    assert scene is not None
    quad = around(Scene.of(ENTITY_ID, scene).corner_quad(), window.middle_lng)
    chosen = tuple(plausible(*FRAME, quad)) if orientations else ()
    frame = Frame(film, 1.0, *FRAME)
    spec = SENSOR_SPECS[FRAME_SENSOR]
    return FrameSearch(
        frame, chosen, film, Grid.over(window, 60.0), SegmentReader(ctx, _layout()), searched, spec.search, None, FRAME_SENSOR, 1
    )


def _layout() -> FrameLayout:
    return FrameLayout(FRAME[0], FRAME[1], 1, (Placement(SEGMENT, 0, 0, *FRAME),))


def test_bad_path_an_unproved_frame_no_orientation_of_which_reaches_the_city_is_not_the_city(world: PipelineWorld, tmp_path: Path) -> None:
    film = _textured(FRAME)
    ctx = _context(world, tmp_path, film)
    search = _search(ctx, film, orientations=False, searched=film_limits(None, _layout()))

    with pytest.raises(StepFailedError) as failed:
        LocateStep()._cropped(ctx, search, NOTHING, _layout())

    assert failed.value.code == Errors.CITY_NOT_FOUND


def test_happy_path_an_unproved_frame_searched_in_part_is_offered_whole_where_its_corners_put_the_city(
    world: PipelineWorld, tmp_path: Path
) -> None:
    film = _textured(FRAME)
    ctx = _context(world, tmp_path, film)
    search = _search(ctx, film, orientations=True, searched=(FRAME[0] // 2, FRAME[1], 0))

    assert isinstance(LocateStep()._cropped(ctx, search, NOTHING, _layout()), Done)

    assert (_scan(world)["width"], _scan(world)["height"]) == FRAME
    expected = records(record(world.version()["calibration"])["expected"])
    assert expected != []
    assert all(int(str(box["width"])) > 0 and int(str(box["height"])) > 0 for box in expected)


def test_happy_path_a_mapping_camera_crop_leaves_the_film_border_out(world: PipelineWorld, tmp_path: Path) -> None:
    film = _textured(FRAME)
    film[:, :30] = 0
    ctx = _context(world, tmp_path, film)
    box = (0, 0, *FRAME)

    kept = inside_film(ctx, FRAME_SENSOR, box, _layout())

    assert kept[0] >= 30
    assert kept[1:] == box[1:]
    assert inside_film(ctx, "KH-4A", box, _layout()) == box
    assert any("the film's border is left out of the crop" in line for line in world.log_lines())
