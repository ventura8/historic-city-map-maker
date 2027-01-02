"""scripts/ci/e2e-split.sh: a busy machine, a host lost mid-run and the host's lock (the fakes: splitutil.py)."""

import os
import subprocess
from pathlib import Path

import pytest
from splitutil import SCRIPT, SSH, Split


@pytest.mark.parametrize(
    ("load", "here", "busy"),
    [("8.10", "auto", True), ("7.99", "auto", False), ("0.50", "none", True), ("30.0", "always", False)],
)
def test_happy_path_a_machine_at_half_its_cores_or_told_so_is_busy(tmp_path: Path, load: str, here: str, busy: bool) -> None:
    loadavg = tmp_path / "loadavg"
    loadavg.write_text(f"{load} 1.00 1.00 1/100 1\n", encoding="utf-8")
    command = f'source "{SCRIPT}" && local_busy'
    env = {**os.environ, "HCM_SPLIT_LOADAVG": str(loadavg), "HCM_SPLIT_CPUS": "16", "HCM_SPLIT_HERE": here}

    result = subprocess.run(["bash", "-c", command], env=env, check=False)

    assert (result.returncode == 0) == busy


def test_happy_path_a_busy_machine_hands_its_part_and_its_other_stages_to_the_last_host(split: Split, tmp_path: Path) -> None:
    loadavg = tmp_path / "loadavg"
    loadavg.write_text("12.00 9.00 8.00 1/100 1\n", encoding="utf-8")

    result = split.run(
        PIPELINE_STAGE="all", HCM_SPLIT_HOSTS="w5090:10 nuc:9", HCM_SPLIT_PARTS="5:1", HCM_SPLIT_LOADAVG=str(loadavg), HCM_SPLIT_CPUS="16"
    )

    assert result.returncode == 0, result.stdout + result.stderr
    assert (
        "[split] this machine is busy (load 12.00, HCM_SPLIT_HERE=auto): its part goes to the hosts, nuc also runs static tests build"
        in result.stdout
    )
    assert "[split] stage 'all': nothing here, 1-10/19 on w5090, 11-19/19 on nuc" in result.stdout
    calls = split.calls()
    assert not any(call.startswith("local ") for call in calls)
    assert f"{SSH} w5090 bash -s -- hcm-ci 1-10/19 duration tier= hcm-quality:local commit= e2e tour-matrix" in calls
    assert f"{SSH} nuc bash -s -- hcm-ci 11-19/19 duration tier= hcm-quality:local commit= static tests build e2e tour-matrix" in calls


def test_bad_path_a_quiet_machine_keeps_its_part(split: Split, tmp_path: Path) -> None:
    loadavg = tmp_path / "loadavg"
    loadavg.write_text("1.00 1.00 1.00 1/100 1\n", encoding="utf-8")

    result = split.run(PIPELINE_STAGE="e2e", HCM_SPLIT_LOADAVG=str(loadavg), HCM_SPLIT_CPUS="16")

    assert "busy" not in result.stdout
    assert "local e2e 4-5/5  duration" in split.calls()


def test_bad_path_a_host_whose_vm_stopped_mid_run_has_its_part_run_on_a_host_that_finished(split: Split) -> None:
    result = split.run(PIPELINE_STAGE="e2e", HCM_SPLIT_HOSTS="pc:4 nuc", FAKE_VANISH_HOST="pc")

    assert result.returncode == 0, result.stdout + result.stderr
    assert "[split] pc dropped out (exit 1, no finished part came back): its part (1-4/7) runs again" in result.stdout
    assert "[split] running the part of pc (1-4/7) on nuc" in result.stdout
    assert split.calls().count(f"{SSH} nuc bash -s -- hcm-ci 1-4/7 duration tier= hcm-quality:local commit= e2e") == 1
    assert (split.root / "reports/split/nuc-for-pc/split-finished").exists()
    assert result.stdout.splitlines()[-1].startswith("[SUCCESS] stage 'e2e' passed")


def test_bad_path_a_host_whose_reports_cannot_come_back_has_its_part_run_here(split: Split) -> None:
    result = split.run(PIPELINE_STAGE="e2e", FAKE_RSYNC_FAIL_HOST="nuc")

    assert "[split] could not copy the reports of nuc" in result.stderr
    assert "[split] running the part of nuc (1-3/5) here" in result.stdout
    assert [call for call in split.calls() if call.startswith("local")] == ["local e2e 4-5/5  duration", "local e2e 1-3/5  duration"]
    assert result.returncode == 0, result.stdout


def test_bad_path_a_silent_host_is_stopped_by_its_probes_and_its_part_runs_elsewhere(split: Split) -> None:
    result = split.run(
        PIPELINE_STAGE="e2e",
        HCM_SPLIT_HOSTS="pc:4 nuc",
        FAKE_HANG_HOST="pc",
        HCM_SPLIT_PROBE_EVERY="0.2",
        HCM_SPLIT_PROBE_MISSES="2",
    )

    assert "[split] pc has not answered 2 probes in a row: stopping its part" in result.stdout
    assert "[split] running the part of pc (1-4/7) on nuc" in result.stdout
    assert result.returncode == 0, result.stdout + result.stderr


def test_bad_path_a_part_that_finished_with_a_failed_test_is_not_run_again(split: Split) -> None:
    result = split.run(PIPELINE_STAGE="e2e", HCM_SPLIT_HOSTS="pc:4 nuc", FAKE_RUN_RC="1")

    assert "runs again" not in result.stdout
    assert result.returncode == 1


@pytest.mark.parametrize(
    ("rc", "copied", "finished", "dropped"),
    [
        ("0", "1", False, False),
        ("0", "0", True, True),
        ("255", "1", True, True),
        ("1", "0", True, True),
        ("1", "1", False, True),
        ("1", "1", True, False),
    ],
)
def test_happy_path_a_lost_part_is_told_from_a_failed_one(tmp_path: Path, rc: str, copied: str, finished: bool, dropped: bool) -> None:
    if finished:
        (tmp_path / "split-finished").write_text("1\n", encoding="utf-8")
    command = f'source "{SCRIPT}" && host_dropped "$@" && echo dropped || echo kept'

    result = subprocess.run(["bash", "-c", command, "bash", rc, str(tmp_path), copied], capture_output=True, text=True, check=True)

    assert result.stdout.strip() == ("dropped" if dropped else "kept")


def remote_script(name: str) -> str:
    """The bash a function of e2e-split.sh sends to the host (its REMOTE heredoc)."""
    text = SCRIPT.read_text(encoding="utf-8")
    body = text.split(f"{name}() {{", 1)[1]
    return body.split("<<'REMOTE'", 1)[1].split("\n", 1)[1].split("\nREMOTE\n", 1)[0]


def test_two_splits_never_both_take_a_host_even_with_a_non_exclusive_mkdir(tmp_path: Path) -> None:
    # uutils coreutils' mkdir checks, then creates: two splits could both take the host. A mkdir that always succeeds
    # stands in for it; the lock must not rely on it.
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    for name, body in (("docker", "exit 0"), ("rsync", "exit 0"), ("mkdir", '/bin/mkdir -p "$@"')):
        (bin_dir / name).write_text(f"#!/usr/bin/env bash\n{body}\n", encoding="utf-8")
        (bin_dir / name).chmod(0o755)
    env = {**os.environ, "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}"}
    target = str(tmp_path / "hcm-ci")
    prepare = remote_script("prepare_remote")
    runs = [
        subprocess.run(["bash", "-s", "--", target], input=prepare, env=env, capture_output=True, text=True, check=False) for _ in range(2)
    ]
    assert [r.returncode for r in runs] == [0, 4]
    subprocess.run(["bash", "-s", "--", target], input=remote_script("release_remote"), env=env, text=True, check=True)
    again = subprocess.run(["bash", "-s", "--", target], input=prepare, env=env, capture_output=True, text=True, check=False)
    assert again.returncode == 0
