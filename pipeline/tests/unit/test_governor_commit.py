"""Windows' free commit memory under WSL (docs/research/M26-governor.md §3): quiet, then paused, and back with a margin."""

from dataclasses import replace

from hcm_pipeline.governor.commit import RESUME_MARGIN_MB, commit_cap, lower
from hcm_pipeline.governor.policy import Choice, PolicyState, decide, effective
from hcm_pipeline.governor.probe import parse_hints
from hcm_pipeline.governor.signals import DEFAULT_PAUSE_MB, DEFAULT_QUIET_MB, Commit

from tests.fakes.machines import SMALL_NO_GPU

AUTO = Choice()


def _free(mb: int) -> Commit:
    return Commit(mb, 12_000, 6_000)


def test_happy_path_short_of_memory_it_goes_quiet_then_pauses_and_comes_back_only_with_the_margin() -> None:
    """S-A141-HAPPY-WSL-COMMIT: the PC's VHS restorer filled Windows' commit memory (2026-12-02)."""
    state = PolicyState()
    steps = []
    for free in (30_000, 11_000, 5_000, 7_000, 8_500, 13_000, 14_500):
        state = decide(replace(SMALL_NO_GPU, commit=_free(free)), AUTO, state, 0.0)
        steps.append(effective(state))
    assert steps == [
        ("full", "idle"),
        ("quiet", "host-memory"),
        ("paused", "host-memory"),
        ("paused", "host-memory"),
        ("quiet", "host-memory"),
        ("quiet", "host-memory"),
        ("quiet", "host-memory"),
    ]
    # The cap is gone; the way back to full is the calm timer's, as after any other pressure.
    assert state.short is None


def test_bad_path_memory_beats_the_owners_full_but_never_lifts_their_pause_and_nothing_known_limits_nothing() -> None:
    """S-A141-BAD-WSL-COMMIT."""
    short = replace(SMALL_NO_GPU, commit=_free(4_000))
    assert effective(decide(short, Choice("full"), PolicyState(), 0.0)) == ("paused", "host-memory")
    assert effective(decide(short, Choice("paused"), PolicyState(), 0.0)) == ("paused", "owner")
    assert effective(decide(replace(SMALL_NO_GPU, commit=_free(11_000)), Choice("quiet"), PolicyState(), 0.0)) == ("quiet", "owner")
    assert effective(decide(SMALL_NO_GPU, AUTO, PolicyState(short="paused"), 0.0)) == ("full", "idle")


def test_the_cap_and_its_margin() -> None:
    assert commit_cap(None, "paused") is None
    assert commit_cap(_free(6_000 + RESUME_MARGIN_MB - 1), "paused") == "paused"
    assert commit_cap(_free(6_000 + RESUME_MARGIN_MB), "paused") == "quiet"
    assert commit_cap(_free(12_000 + RESUME_MARGIN_MB - 1), "quiet") == "quiet"
    assert commit_cap(_free(12_000), None) is None
    assert lower("full", "quiet") == "quiet"
    assert lower("paused", "quiet") == "paused"


def test_the_hints_carry_the_commit_and_the_owners_thresholds() -> None:
    assert parse_hints({"at": 0, "commit": {"freeMb": 9000, "quietMb": 20000, "pauseMb": 8000}}, 0).commit == Commit(9000, 20000, 8000)
    assert parse_hints({"at": 0, "commit": {"freeMb": 9000}}, 0).commit == Commit(9000, DEFAULT_QUIET_MB, DEFAULT_PAUSE_MB)
    assert parse_hints({"at": 0, "commit": {"freeMb": None}}, 0).commit is None
    assert parse_hints({"at": 0, "commit": 9000}, 0).commit is None
    assert parse_hints({"at": 0}, 0).commit is None
