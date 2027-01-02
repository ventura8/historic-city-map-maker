"""The e2e matrices of ci.yml and nightly.yml: together their shards run every test of every tier exactly once.

A shard list is written by hand, so a slice left out would drop its tests without any red run. Each job's `tier` is
E2E_TIER, its `shard` E2E_SHARD and its `admin-part` E2E_ADMIN_PART. Only "index/total" is allowed here: Playwright rounds a
"first-last/total" range (e2e/split.ts) differently, and a tour-matrix cut with both lost one test of 2,155 (2027-01-02).
"""

import re
import subprocess
from collections import defaultdict
from pathlib import Path
from typing import Any

import pytest
from ruamel.yaml import YAML

ROOT = Path(__file__).resolve().parents[3]
SHARD = re.compile(r"(\d+)/(\d+)")
PUSH_TIERS = {"admin", "smoke", "a11y", "nogl", "tour", "fn"}
NIGHTLY_ONLY = {"tour-matrix", "repeat"}
# The admin specs run one at a time behind their lock, so only a cut by measured time gives equal jobs.
BY_DURATION = {"admin", "repeat"}
Job = dict[str, str]


def jobs(workflow: str) -> list[Job]:
    parsed: Any = YAML(typ="safe").load((ROOT / ".github" / "workflows" / workflow).read_text(encoding="utf-8"))
    return [dict(job) for job in parsed["jobs"]["e2e"]["strategy"]["matrix"]["include"]]


def nightly_step(job: str, name: str) -> dict[str, Any]:
    parsed: Any = YAML(typ="safe").load((ROOT / ".github" / "workflows" / "nightly.yml").read_text(encoding="utf-8"))
    return next(dict(step) for step in parsed["jobs"][job]["steps"] if step.get("name") == name)


def run_step(step: dict[str, Any], cwd: Path, env: dict[str, str]) -> None:
    subprocess.run(["bash", "-e", "-c", step["run"]], cwd=cwd, env={"PATH": "/usr/bin:/bin", **env}, check=True)


def slice_of(shard: str) -> tuple[int, int]:
    match = SHARD.fullmatch(shard)
    assert match is not None, f"{shard!r} is not index/total"
    return int(match[1]), int(match[2])


def gaps(matrix: list[Job]) -> list[str]:
    """What is wrong with the shards of each tier list: two totals, a slice left out, a slice run twice."""
    taken: dict[str, list[int]] = defaultdict(list)
    totals: dict[str, set[int]] = defaultdict(set)
    for job in matrix:
        index, total = slice_of(job["shard"])
        taken[job["tier"]].append(index)
        totals[job["tier"]].add(total)
    mixed = [f"{tier}: totals {sorted(found)}" for tier, found in totals.items() if len(found) > 1]
    return mixed + holes(taken, totals)


def holes(taken: dict[str, list[int]], totals: dict[str, set[int]]) -> list[str]:
    """The tiers whose slices are not each of 1..total exactly once."""
    return [f"{tier}: slices {sorted(found)}" for tier, found in taken.items() if sorted(found) != list(range(1, max(totals[tier]) + 1))]


@pytest.mark.parametrize(("workflow", "tiers"), [("ci.yml", PUSH_TIERS), ("nightly.yml", PUSH_TIERS | NIGHTLY_ONLY)])
def test_happy_path_every_tier_runs_whole(workflow: str, tiers: set[str]) -> None:
    matrix = jobs(workflow)

    assert gaps(matrix) == []
    assert {tier for job in matrix for tier in job["tier"].split(",")} == tiers


@pytest.mark.parametrize("workflow", ["ci.yml", "nightly.yml"])
def test_happy_path_the_locked_tiers_are_cut_by_measured_time(workflow: str) -> None:
    for job in jobs(workflow):
        timed = bool(BY_DURATION & set(job["tier"].split(",")))
        assert (job.get("admin-part") == "duration") is timed, job["part"]


def test_happy_path_nightly_gives_each_tier_to_its_stage() -> None:
    assert all(job["stage"] == (job["tier"] if job["tier"] in NIGHTLY_ONLY else "e2e") for job in jobs("nightly.yml"))


@pytest.mark.parametrize("workflow", ["ci.yml", "nightly.yml"])
def test_happy_path_a_part_is_named_after_its_shard(workflow: str) -> None:
    assert all(job["part"].endswith(f" {job['shard']}") for job in jobs(workflow))


@pytest.mark.parametrize(
    ("shards", "problem"),
    [
        (["1/3", "3/3"], "fn: slices [1, 3]"),
        (["1/2", "2/2", "2/2"], "fn: slices [1, 2, 2]"),
        (["1/2", "2/3"], "fn: totals [2, 3]"),
    ],
)
def test_bad_path_a_missing_or_repeated_slice_is_named(shards: list[str], problem: str) -> None:
    assert problem in gaps([{"tier": "fn", "shard": shard} for shard in shards])


def workflow_steps() -> list[tuple[str, dict[str, Any]]]:
    """Every step of every workflow, with its file's name."""
    paths = sorted((ROOT / ".github" / "workflows").glob("*.yml"))
    files = [(path.name, YAML(typ="safe").load(path.read_text(encoding="utf-8"))) for path in paths]
    return [(name, step) for name, parsed in files for job in parsed["jobs"].values() for step in job.get("steps", [])]


def test_bad_path_a_step_that_pipes_its_stage_needs_pipefail() -> None:
    """`bash -e` without `shell: bash` has no pipefail: tee's 0 hid a failed nightly stage until 2027-01-02."""
    piped = [(name, step) for name, step in workflow_steps() if "run-all-checks.sh" in step.get("run", "") and "|" in step["run"]]

    assert piped
    assert [f"{name}: {step.get('name')}" for name, step in piped if step.get("shell") != "bash"] == []


def test_bad_path_a_nightly_stage_stops_before_its_job_does() -> None:
    """A job past its deadline is cancelled and skips its uploads; a step past its own limit has failed and does not."""
    parsed: Any = YAML(typ="safe").load((ROOT / ".github" / "workflows" / "nightly.yml").read_text(encoding="utf-8"))
    setup_minutes = 5

    limit = nightly_step("e2e", "E2E stage")["timeout-minutes"]

    assert limit + setup_minutes < parsed["jobs"]["e2e"]["timeout-minutes"]
    assert f"{limit} minute limit" in nightly_step("e2e", "Say that the stage did not end")["run"]


@pytest.mark.parametrize(("last_line", "said"), [("  running", True), ("[FAILURE] stage 'repeat' failed: e2e/playwright-repeat", False)])
def test_bad_path_a_part_without_a_verdict_is_named_in_its_log(tmp_path: Path, last_line: str, said: bool) -> None:
    log = tmp_path / "e2e-30.log"
    log.write_text(f"[part] repeat 1/12\n{last_line}\n", encoding="utf-8")

    run_step(nightly_step("e2e", "Say that the stage did not end"), tmp_path, {"PART": "repeat 1/12", "LOG_FILE": str(log)})

    assert ("[FAILURE] repeat 1/12: no verdict" in log.read_text(encoding="utf-8")) is said


@pytest.mark.parametrize(
    ("gh", "first"),
    [
        ("echo '[job] repeat 2/12: cancelled'", "[job] repeat 2/12: cancelled"),
        ("exit 1", "[FAILURE] the job list could not be read: open the run to see which parts failed"),
    ],
)
def test_bad_path_the_report_names_the_jobs_that_left_no_log(tmp_path: Path, gh: str, first: str) -> None:
    stub = tmp_path / "bin" / "gh"
    stub.parent.mkdir()
    stub.write_text(f"#!/bin/sh\n{gh}\n", encoding="utf-8")
    stub.chmod(0o755)
    (tmp_path / "logs").mkdir()
    (tmp_path / "logs" / "e2e-3.log").write_text("[part] tour 1/6\n", encoding="utf-8")
    env = {"PATH": f"{stub.parent}:/usr/bin:/bin", "RUN_PATH": "repos/o/r/actions/runs/1/attempts/1", "BROKEN_JOBS": "."}

    run_step(nightly_step("report", "Collect the verdicts"), tmp_path, env)

    assert (tmp_path / "nightly.log").read_text(encoding="utf-8").splitlines() == [first, "[part] tour 1/6"]
