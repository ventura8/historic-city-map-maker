"""The e2e matrices of ci.yml and nightly.yml: together their shards run every test of every tier exactly once.

A shard list is written by hand, so a slice left out would drop its tests without any red run. Each job's `tier` is
E2E_TIER, its `shard` E2E_SHARD and its `admin-part` E2E_ADMIN_PART. Only "index/total" is allowed here: Playwright rounds a
"first-last/total" range (e2e/split.ts) differently, and a tour-matrix cut with both lost one test of 2,155 (2027-01-02).
"""

import re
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
    holes = [f"{tier}: slices {sorted(taken[tier])}" for tier in taken if sorted(taken[tier]) != list(range(1, max(totals[tier]) + 1))]
    return mixed + holes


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


def test_bad_path_a_step_that_pipes_its_stage_needs_pipefail() -> None:
    """`bash -e` without `shell: bash` has no pipefail: tee's 0 hid a failed nightly stage until 2027-01-02."""
    for path in sorted((ROOT / ".github" / "workflows").glob("*.yml")):
        parsed: Any = YAML(typ="safe").load(path.read_text(encoding="utf-8"))
        for job in parsed["jobs"].values():
            for step in job.get("steps", []):
                if "run-all-checks.sh" in step.get("run", "") and "|" in step["run"]:
                    assert step.get("shell") == "bash", f"{path.name}: {step.get('name')}"
