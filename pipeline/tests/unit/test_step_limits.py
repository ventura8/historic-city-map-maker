"""A step held to its running-time limit and `locate`'s search to its camera's budget, on a fake clock (live 2026-11-12: an hour in `locate`
on the KH-5 frame DS09065A089MC039 held the computer's queue): the step fails with one clear line, the search crops by the footprint."""

from collections.abc import Callable
from types import SimpleNamespace
from typing import cast

import pytest
from hcm_pipeline.calibrate.chain import Found, FrameSearch
from hcm_pipeline.contract import SENSOR_SPECS, Errors
from hcm_pipeline.governor.actuate import Gate
from hcm_pipeline.jobs import JobContext, RunFlags, StepDeadline, StepTimeLimitError
from hcm_pipeline.runner import JobRunner, RunOutcome, RunSettings
from hcm_pipeline.steps import locate
from hcm_pipeline.steps.locate import SearchBudget

from tests.fakes.world import PipelineWorld, dig
from tests.unit.test_runner import JOB, Scripted, scripted, seed, statuses

# The chain is replaced in these tests: the search it is given is never read.
SEARCH = cast(FrameSearch, object())


def test_happy_path_a_step_within_its_limit_runs_on(world: PipelineWorld) -> None:
    """Scenarios: S-P01-HAPPY-STEP-LIMIT"""

    def quick(ctx: JobContext) -> None:
        world.clock.now += 59
        ctx.checkpoint()

    settings = RunSettings(heartbeat_seconds=3600, step_limits={"georef": 60})
    outcome = JobRunner(seed(world), world.services(), scripted(georef=Scripted("georef", action=quick)), settings).run()

    assert outcome is RunOutcome.DONE
    assert statuses(world)["georef"] == "done"


def test_bad_path_a_step_past_its_limit_fails_the_job_with_one_clear_line(world: PipelineWorld) -> None:
    """Scenarios: S-P01-BAD-STEP-LIMIT"""

    def stuck(ctx: JobContext) -> None:
        while True:
            world.clock.now += 600
            ctx.checkpoint()

    settings = RunSettings(heartbeat_seconds=3600, step_limits={"georef": 45 * 60})
    outcome = JobRunner(seed(world), world.services(), scripted(georef=Scripted("georef", action=stuck)), settings).run()

    assert outcome is RunOutcome.FAILED
    assert dig(world.job(JOB), "error", "code") == Errors.STEP_DURATION_LIMIT
    assert dig(world.job(JOB), "error", "params") == {"step": "georef", "running": "3000", "paused": "0"}
    assert statuses(world)["georef"] == "failed"


def test_happy_path_every_step_has_a_limit_and_locate_the_shortest_of_the_long_ones() -> None:
    settings = RunSettings()

    assert settings.limit_of("locate") == 45 * 60
    assert settings.limit_of("export") == 3 * 3600
    assert settings.limit_of("pyramid") == 6 * 3600
    assert RunSettings(step_limits={"locate": 5}).limit_of("locate") == 5
    assert SENSOR_SPECS["KH-5"].search_seconds < settings.limit_of("locate")


def test_bad_path_a_deadline_passed_stops_at_the_next_checkpoint_only() -> None:
    now = [0.0]
    flags = RunFlags()
    flags.enter("place", 0.0, 1.0, StepDeadline("place", 0.0, 10.0, lambda: now[0]))
    flags.check()
    now[0] = 11.0

    with pytest.raises(StepTimeLimitError) as stopped:
        flags.check()

    assert stopped.value.params == {"step": "place", "running": "11", "paused": "0"}
    flags.enter("export", 0.0, 1.0)
    flags.check()


def test_only_pauses_during_this_step_reduce_its_running_time() -> None:
    now = [0.0]
    gate = Gate(lambda: now[0])
    flags = RunFlags(gate=gate)
    gate.pause()
    now[0] = 100
    flags.enter("place", 0, 1, StepDeadline("place", now[0], 10, lambda: now[0]))
    now[0] += 200
    gate.resume()
    now[0] += 10
    flags.check()
    now[0] += 1
    with pytest.raises(StepTimeLimitError) as stopped:
        flags.check()
    assert stopped.value.params == {"step": "place", "running": "11", "paused": "200"}


def test_wall_ceiling_ends_a_continuous_pause() -> None:
    now = [0.0]
    gate = Gate(lambda: now[0])
    flags = RunFlags(gate=gate)
    deadline = StepDeadline("place", 0, 60, lambda: now[0])
    flags.enter("place", 0, 1, deadline)
    gate.pause()
    now[0] = deadline.wall_limit() + 1
    assert flags.gdal_progress(0.5, "", None) == 0
    with pytest.raises(StepTimeLimitError) as stopped:
        flags.check()
    assert stopped.value.params == {"step": "place", "running": "0", "paused": "604801"}


def _budget(world: PipelineWorld, seconds: float) -> tuple[SearchBudget, list[int]]:
    ticks: list[int] = []
    ctx = SimpleNamespace(services=SimpleNamespace(clock=world.clock), checkpoint=lambda: ticks.append(1))
    return SearchBudget(cast(JobContext, ctx), seconds), ticks


def test_happy_path_a_search_within_its_budget_answers_what_the_chain_found(world: PipelineWorld, monkeypatch: pytest.MonkeyPatch) -> None:
    """Scenarios: S-P06-HAPPY-SEARCH-BUDGET"""
    found = Found(None, "votes", None, (12, 20), None, ())

    def chain(_search: FrameSearch, tick: Callable[[], None], _say: object, _grace: object = None) -> Found:
        world.clock.now += 60
        tick()
        return found

    monkeypatch.setattr(locate, "find_frame", chain)
    budget, ticks = _budget(world, 600)

    assert budget.find(SEARCH, lambda _line: None) is found
    assert not budget.timed_out
    assert ticks == [1]


def test_bad_path_a_search_past_its_budget_ends_not_found_and_searches_no_more_windows(
    world: PipelineWorld, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenarios: S-P06-BAD-SEARCH-BUDGET"""
    calls: list[int] = []

    def endless(_search: FrameSearch, tick: Callable[[], None], _say: object, _grace: object = None) -> Found:
        calls.append(1)
        while True:
            world.clock.now += 120
            tick()

    monkeypatch.setattr(locate, "find_frame", endless)
    budget, _ticks = _budget(world, SENSOR_SPECS["KH-5"].search_seconds)
    said: list[str] = []

    first = budget.find(SEARCH, said.append)
    second = budget.find(SEARCH, said.append)

    assert budget.timed_out
    assert first.proof is None
    assert second.proof is None
    assert first.votes == (0, 0)
    assert calls == [1]
    assert said == ["the search ran out of its 10 min: the remaining windows were not searched"]


def test_happy_path_a_matchers_proposals_are_proved_past_the_search_time(world: PipelineWorld, monkeypatch: pytest.MonkeyPatch) -> None:
    """Scenarios: S-P06-HAPPY-PROOF-GRACE"""
    found = Found(None, "local-ai", None, (0, 0), None, ())

    def late(_search: FrameSearch, tick: Callable[[], None], _say: object, grace: Callable[[], None]) -> Found:
        world.clock.now += 590
        grace()
        grace()
        world.clock.now += locate.MATCHER_PROOF_GRACE_SECONDS - 1
        tick()
        return found

    monkeypatch.setattr(locate, "find_frame", late)
    budget, _ticks = _budget(world, 600)

    assert budget.find(SEARCH, lambda _line: None) is found
    assert not budget.timed_out
    assert SENSOR_SPECS["KH-7"].search_seconds + locate.MATCHER_PROOF_GRACE_SECONDS < RunSettings().limit_of("locate") - 60


def test_bad_path_the_grace_is_given_once_and_then_the_search_ends(world: PipelineWorld, monkeypatch: pytest.MonkeyPatch) -> None:
    """Scenarios: S-P06-BAD-PROOF-GRACE-ONCE"""

    def greedy(_search: FrameSearch, tick: Callable[[], None], _say: object, grace: Callable[[], None]) -> Found:
        grace()
        world.clock.now += locate.MATCHER_PROOF_GRACE_SECONDS + 1
        grace()
        tick()
        return Found(None, "local-ai", None, (0, 0), None, ())

    monkeypatch.setattr(locate, "find_frame", greedy)
    budget, _ticks = _budget(world, 60)

    assert budget.find(SEARCH, lambda _line: None).how == "none"
    assert budget.timed_out
