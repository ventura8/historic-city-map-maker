"""parallel.py: what runs at once follows the free memory as well as the cores; overrides and the low-memory mode."""

import runpy
import sys
from pathlib import Path

import parallel
import pytest
from parallel import Machine

LAPTOP = Machine(cpus=16, available_gib=9)
SCRIPT = Path(parallel.__file__)


@pytest.mark.parametrize(
    ("name", "machine", "expected"),
    [
        ("lint", Machine(16, 30), 7),
        ("lint", LAPTOP, 2),
        ("lint", Machine(16, 14), 3),
        ("lint", Machine(16, 19), 4),
        ("lint", Machine(16, 3), 1),
        ("lint", Machine(16, None), 8),
        ("lint", Machine(2, 30), 1),
        ("gates", Machine(16, 30), 15),
        ("gates", LAPTOP, 4),
        ("vitest", LAPTOP, 4),
        ("playwright", Machine(16, 30), 8),
        ("playwright", LAPTOP, 3),
        ("playwright", Machine(20, 21), 7),
        ("playwright", Machine(16, None), 8),
        ("pytest", Machine(16, 12), 6),
        ("pytest", Machine(16, None), 16),
    ],
)
def test_happy_path_the_count_is_the_smaller_of_what_cores_and_free_memory_allow(name: str, machine: Machine, expected: int) -> None:
    assert parallel.workers(name, {}, machine) == expected


def test_happy_path_the_low_memory_mode_runs_gates_one_at_a_time_with_one_lint_worker() -> None:
    low = {parallel.LOW_VARIABLE: "1"}
    roomy = Machine(32, 64)

    assert [parallel.workers(name, low, roomy) for name in ("gates", "lint", "vitest", "playwright", "pytest")] == [1, 1, 2, 2, 4]


def test_happy_path_overrides_cap_every_kind_and_set_the_lint_workers() -> None:
    roomy = Machine(32, 64)

    assert parallel.workers("gates", {parallel.MAX_VARIABLE: "3"}, roomy) == 3
    assert parallel.workers("lint", {parallel.MAX_VARIABLE: "3"}, roomy) == 3
    assert parallel.workers("lint", {parallel.LINT_VARIABLE: "6", parallel.LOW_VARIABLE: "1"}, roomy) == 6
    assert parallel.workers("playwright", {parallel.LINT_VARIABLE: "6"}, LAPTOP) == 3


@pytest.mark.parametrize("value", ["", "0", "-1", "many"])
def test_bad_path_an_unusable_override_is_ignored(value: str) -> None:
    assert parallel.workers("lint", {parallel.MAX_VARIABLE: value, parallel.LINT_VARIABLE: value}, Machine(16, 14)) == 3


def test_happy_path_the_tools_get_their_counts_unless_already_told() -> None:
    assert parallel.tool_variables({}, LAPTOP) == {
        "HCM_LINT_WORKERS": "2",
        "VITEST_MAX_WORKERS": "4",
        "HCM_E2E_WORKERS": "3",
        "HCM_PYTEST_WORKERS": "4",
    }
    assert parallel.tool_variables({"HCM_E2E_WORKERS": "1"}, LAPTOP) == {
        "HCM_LINT_WORKERS": "2",
        "VITEST_MAX_WORKERS": "4",
        "HCM_PYTEST_WORKERS": "4",
    }


def test_happy_path_the_free_memory_is_read_in_whole_gib(tmp_path: Path) -> None:
    meminfo = tmp_path / "meminfo"
    meminfo.write_text("MemTotal:       32000000 kB\nMemAvailable:    9500000 kB\n", encoding="utf-8")

    assert parallel.available_gib(meminfo) == 9
    assert parallel.this_machine().cpus >= 1


@pytest.mark.parametrize("text", ["MemTotal: 1 kB\n", "MemAvailable:\n", "MemAvailable: lots kB\n"])
def test_bad_path_a_meminfo_without_the_figure_leaves_only_the_cores(tmp_path: Path, text: str) -> None:
    meminfo = tmp_path / "meminfo"
    meminfo.write_text(text, encoding="utf-8")

    assert parallel.available_gib(meminfo) is None
    assert parallel.available_gib(tmp_path / "missing") is None


def test_happy_path_a_container_limit_caps_the_available_memory(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    (tmp_path / "memory.max").write_text(f"{8 * 1024**3}\n", encoding="utf-8")
    (tmp_path / "memory.current").write_text(f"{1024**3}\n", encoding="utf-8")
    monkeypatch.setattr(parallel, "CGROUP", tmp_path)
    monkeypatch.setattr(parallel, "available_gib", lambda: 20)

    assert parallel.cgroup_spare_gib(tmp_path) == 7
    assert parallel.this_machine().available_gib == 7


@pytest.mark.parametrize(("limit", "used"), [("max", "1024"), ("123", None), (None, None)])
def test_bad_path_no_limit_or_no_cgroup_leaves_the_host_figure(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, limit: str | None, used: str | None
) -> None:
    for name, value in (("memory.max", limit), ("memory.current", used)):
        if value is not None:
            (tmp_path / name).write_text(value, encoding="utf-8")
    monkeypatch.setattr(parallel, "CGROUP", tmp_path)
    monkeypatch.setattr(parallel, "available_gib", lambda: 20)

    assert parallel.cgroup_spare_gib(tmp_path) is None
    assert parallel.this_machine().available_gib == 20


def test_bad_path_neither_figure_leaves_only_the_cores(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(parallel, "cgroup_spare_gib", lambda _cgroup: None)
    monkeypatch.setattr(parallel, "available_gib", lambda: None)

    assert parallel.this_machine().available_gib is None


def test_happy_path_the_command_prints_one_number(caplog: pytest.LogCaptureFixture, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(parallel.LINT_VARIABLE, "3")

    assert parallel.main(["lint"]) == 0
    assert caplog.messages == ["3"]


@pytest.mark.parametrize("argv", [[], ["lint", "gates"], ["everything"]])
def test_bad_path_an_unknown_kind_is_a_usage_error(argv: list[str], caplog: pytest.LogCaptureFixture) -> None:
    assert parallel.main(argv) == parallel.EXIT_USAGE
    assert caplog.messages == ["usage: parallel.py <lint|gates|vitest|playwright|pytest>"]


def test_happy_path_the_script_runs_as_a_program(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(sys, "argv", [str(SCRIPT), "gates"])

    with pytest.raises(SystemExit) as ended:
        runpy.run_path(str(SCRIPT), run_name="__main__")

    assert ended.value.code == 0


@pytest.mark.parametrize(("name", "variable"), [("playwright", "PLAYWRIGHT_WORKERS"), ("vitest", "VITEST_MAX_THREADS")])
def test_budget_sets_worker_count_and_existing_output_wins(name: str, variable: str) -> None:
    env = {variable: "3"}
    assert parallel.workers(name, env, LAPTOP) == 3
    assert parallel.tool_variables(env, LAPTOP)[parallel.VARIABLES[name]] == "3"
    env[parallel.VARIABLES[name]] = "7"
    assert parallel.VARIABLES[name] not in parallel.tool_variables(env, LAPTOP)
    assert parallel.workers(name, {variable: "3", parallel.MAX_VARIABLE: "2"}, LAPTOP) == 2


@pytest.mark.parametrize("value", ["", "0", "-1", "many", "1.5"])
def test_invalid_budget_keeps_machine_default(value: str) -> None:
    assert parallel.workers("vitest", {"VITEST_MAX_THREADS": value}, LAPTOP) == 4
    assert parallel.workers("playwright", {"PLAYWRIGHT_WORKERS": value}, LAPTOP) == 3
