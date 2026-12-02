"""A disk too small for the job, found before a step writes (2026-12-02, join jn-mx0y3mkc), and the scratch folder of the run."""

from pathlib import Path

from hcm_pipeline.contract import Errors
from hcm_pipeline.jobs import JobContext, NoRoomError
from hcm_pipeline.join.room import no_room
from hcm_pipeline.placing import scratch
from hcm_pipeline.runner import JobRunner, RunOutcome, RunSettings
from hcm_pipeline.worker.runtime import SCRATCH_DIR, clear_scratch

from tests.fakes.world import PipelineWorld, dig
from tests.unit.test_runner import JOB, Scripted, runner, scripted, seed, statuses
from tests.unit.test_runner_resilience import on_worker

NEED = 17_187_387_098


def too_small(ctx: JobContext) -> None:
    raise no_room(ctx.workdir, NEED, 16_186_155_008, "no room for this join")


def test_happy_path_too_small_a_disk_on_the_owners_computer_hands_the_job_back_with_its_need(world: PipelineWorld) -> None:
    """Scenarios: S-P04-HAPPY-ROOM-NEED"""
    steps = scripted(warp=Scripted("warp", action=too_small))

    assert runner(world, on_worker(seed(world)), steps).run() is RunOutcome.DISK_FULL

    job = world.job(JOB)
    assert job["status"] != "failed"
    assert job["diskNeedBytes"] == NEED
    assert statuses(world)["warp"] == "pending"
    assert any("too little free disk" in line for line in world.log_lines(JOB))


def test_bad_path_too_small_a_disk_in_cloud_run_fails_with_the_room_message(world: PipelineWorld) -> None:
    """Scenarios: S-P04-BAD-ROOM-NEED-CLOUD"""
    steps = scripted(warp=Scripted("warp", action=too_small))

    assert runner(world, seed(world), steps).run() is RunOutcome.FAILED

    assert dig(world.job(JOB), "error", "code") == Errors.JOIN_NO_ROOM
    assert "diskNeedBytes" not in world.job(JOB)


def test_happy_path_the_scratch_goes_in_the_given_folder(world: PipelineWorld, tmp_path: Path) -> None:
    seen: list[Path] = []
    steps = scripted(warp=Scripted("warp", action=lambda ctx: seen.append(ctx.workdir)))
    settings = RunSettings(heartbeat_seconds=3600, scratch_root=tmp_path / "work" / SCRATCH_DIR)

    JobRunner(on_worker(seed(world)), world.services(), steps, settings).run()

    assert seen
    assert seen[0].parent == tmp_path / "work" / SCRATCH_DIR
    assert not seen[0].exists()


def test_bad_path_what_a_crashed_run_left_in_the_scratch_goes_before_the_next(tmp_path: Path) -> None:
    root = tmp_path / SCRATCH_DIR
    (root / "hcm-old-1").mkdir(parents=True)
    (root / "hcm-old-1" / "mosaic.tif").write_bytes(b"x")
    (root / "stray.part").write_bytes(b"y")

    assert clear_scratch(root) == root
    assert list(root.iterdir()) == []
    assert clear_scratch(tmp_path / "new") == tmp_path / "new"


def test_happy_path_an_imports_no_room_carries_its_need() -> None:
    error = scratch.no_room(Path("/work/.scratch"), NEED, 1)
    assert isinstance(error, NoRoomError)
    assert error.need_bytes == NEED
    assert error.code == Errors.IMPORT_NO_ROOM
