"""The governor's policy: profiles, hysteresis, battery and heat (docs/research/M26-governor.md §3)."""

from dataclasses import replace

import pytest
from hcm_pipeline.governor.policy import CALM_S, HOT_HOLD_S, TICK_S, Choice, PolicyState, decide, effective, heat_said, pressure
from hcm_pipeline.governor.signals import Cpu, Gpu, Power, Usage
from hypothesis import given, settings
from hypothesis import strategies as st

from tests.fakes.machines import LINUX_NVIDIA_CDI, SMALL_NO_GPU

AUTO = Choice()


def test_an_idle_computer_runs_full() -> None:
    state = decide(LINUX_NVIDIA_CDI, AUTO, PolicyState(), 0.0)
    assert effective(state) == ("full", "idle")


def test_the_user_active_goes_quiet_within_one_tick_and_back_only_after_calm() -> None:
    active = replace(LINUX_NVIDIA_CDI, idle_s=1.0)
    state = decide(active, AUTO, PolicyState(), 0.0)
    assert effective(state) == ("quiet", "user-active")
    state = decide(LINUX_NVIDIA_CDI, AUTO, state, TICK_S)
    assert effective(state) == ("quiet", "user-active")
    state = decide(LINUX_NVIDIA_CDI, AUTO, state, TICK_S + CALM_S - 1)
    assert effective(state)[0] == "quiet"
    state = decide(LINUX_NVIDIA_CDI, AUTO, state, TICK_S + CALM_S)
    assert effective(state) == ("full", "idle")


def test_other_programs_busy_make_it_quiet() -> None:
    busy = replace(SMALL_NO_GPU, usage=Usage(10.0, 55.0, 100))
    assert pressure(busy) == "others-busy"
    assert effective(decide(busy, AUTO, PolicyState(), 0.0)) == ("quiet", "others-busy")


def test_the_owners_choice_wins_over_activity() -> None:
    active = replace(LINUX_NVIDIA_CDI, idle_s=0.0)
    assert effective(decide(active, Choice("full"), PolicyState(), 0.0)) == ("full", "owner")
    assert effective(decide(LINUX_NVIDIA_CDI, Choice("quiet"), PolicyState(), 0.0)) == ("quiet", "owner")


def test_on_battery_it_is_quiet_and_pauses_low_unless_allowed() -> None:
    """Scenarios: S-A141-BAD-BATTERY"""
    battery = replace(LINUX_NVIDIA_CDI, power=Power("battery", 60))
    assert effective(decide(battery, AUTO, PolicyState(), 0.0)) == ("quiet", "battery")
    low = replace(battery, power=Power("battery", 20))
    assert effective(decide(low, AUTO, PolicyState(), 0.0)) == ("paused", "battery")
    assert effective(decide(low, Choice(battery_allowed=True), PolicyState(), 0.0)) == ("quiet", "battery")
    # Back on the mains: quiet through the calm, then full.
    paused = decide(low, AUTO, PolicyState(), 0.0)
    calm = decide(LINUX_NVIDIA_CDI, AUTO, paused, 1.0)
    assert effective(calm)[0] == "quiet"
    assert effective(decide(LINUX_NVIDIA_CDI, AUTO, calm, 1.0 + CALM_S))[0] == "full"


def test_heat_steps_down_one_level_and_back_five_degrees_below() -> None:
    """Scenarios: S-A141-BAD-THERMAL"""
    hot = replace(LINUX_NVIDIA_CDI, cpu=Cpu(16, temp_c=95.0))
    warm = replace(hot, cpu=Cpu(16, temp_c=91.0))
    cool = replace(hot, cpu=Cpu(16, temp_c=90.0))
    first = decide(hot, AUTO, PolicyState(), 0.0)
    assert effective(first) == ("full", "idle")
    cooled = decide(cool, AUTO, first, TICK_S)
    assert not decide(hot, AUTO, cooled, 2 * TICK_S).hot

    state = decide(hot, Choice("quiet"), first, TICK_S)
    assert effective(state) == ("paused", "thermal")
    assert decide(hot, AUTO, state, TICK_S + HOT_HOLD_S).hot
    assert decide(warm, AUTO, state, 2 * TICK_S).hot
    assert not decide(cool, AUTO, state, 2 * TICK_S).hot
    unknown = replace(hot, cpu=Cpu(16))
    assert decide(unknown, AUTO, state, 2 * TICK_S).hot
    assert not decide(unknown, AUTO, state, TICK_S + HOT_HOLD_S).hot


def test_the_heat_said_names_the_sensor_its_reading_and_its_limit() -> None:
    nuc = replace(LINUX_NVIDIA_CDI, cpu=Cpu(16, temp_c=103.0, sensor="x86_pkg_temp", hot_c=103.0))
    assert heat_said(nuc) == "processor x86_pkg_temp 103.0 °C of 103.0 °C"
    card = replace(LINUX_NVIDIA_CDI.gpus[0], temp_c=84.0)
    assert heat_said(replace(LINUX_NVIDIA_CDI, cpu=Cpu(16), gpus=(card,))) == (
        "processor sensor ? °C of 95.0 °C, graphics card 84.0 °C of 83.0 °C"
    )


def test_a_processor_made_to_run_near_its_own_limit_is_hot_only_near_it() -> None:
    # The NUC's Core Ultra 7 255H (TjMax 105 °C, hot at 103) at 96 to 101 °C keeps working; two samples at 103 step it down.
    nuc = Cpu(16, temp_c=101.0, sensor="x86_pkg_temp", hot_c=103.0)
    working = replace(LINUX_NVIDIA_CDI, cpu=nuc)
    hot = replace(LINUX_NVIDIA_CDI, cpu=replace(nuc, temp_c=103.0))
    assert not decide(working, AUTO, decide(working, AUTO, PolicyState(), 0.0), TICK_S).hot
    state = decide(hot, AUTO, decide(hot, AUTO, PolicyState(), 0.0), TICK_S)
    assert state.hot
    assert decide(replace(LINUX_NVIDIA_CDI, cpu=replace(nuc, temp_c=99.0)), AUTO, state, 2 * TICK_S).hot
    assert not decide(replace(LINUX_NVIDIA_CDI, cpu=replace(nuc, temp_c=98.0)), AUTO, state, 2 * TICK_S).hot


def test_a_hot_graphics_card_counts() -> None:
    card = replace(LINUX_NVIDIA_CDI.gpus[0], temp_c=84.0)
    hot = replace(LINUX_NVIDIA_CDI, gpus=(card, Gpu("x", "y", 0)))
    state = decide(hot, AUTO, PolicyState(), 0.0)
    assert effective(state) == ("quiet", "thermal")
    assert decide(LINUX_NVIDIA_CDI, AUTO, state, TICK_S).hot
    cool = replace(hot, gpus=(replace(card, temp_c=75.0),))
    assert not decide(cool, AUTO, state, TICK_S).hot


@settings(max_examples=60, deadline=None)
@given(st.lists(st.tuples(st.floats(0, 300), st.floats(0, 100)), min_size=2, max_size=40))
def test_the_hysteresis_never_flaps(ticks: list[tuple[float, float]]) -> None:
    """Under any sequence of activity, full never follows quiet sooner than `CALM_S` after the last pressure."""
    state, now, last_pressure = PolicyState(), 0.0, None
    for idle, others in ticks:
        signals = replace(SMALL_NO_GPU, idle_s=idle, usage=Usage(0.0, others, 0))
        state = decide(signals, AUTO, state, now)
        if pressure(signals) is not None:
            last_pressure = now
            assert state.active == "quiet"
        elif state.active == "full" and last_pressure is not None:
            assert now - last_pressure >= CALM_S
        now += TICK_S


@pytest.mark.parametrize("idle", [None, 30.0])
def test_unknown_or_old_input_is_not_activity(idle: float | None) -> None:
    signals = replace(SMALL_NO_GPU, idle_s=idle)
    assert pressure(signals) is None
    state = decide(signals, AUTO, PolicyState(active="quiet", why="user-active"), 0.0)
    assert effective(decide(signals, AUTO, state, CALM_S)) == ("full", "idle")
