"""scripts/ci/e2e-split.sh: a stage's Playwright runs split between this machine and a second one over ssh.

Each test copies the script into a throwaway tree whose scripts/ci/run-all-checks.sh is a stub (it records the stage,
E2E_SHARD, E2E_TIER and E2E_ADMIN_PART it was given, writes the blob report and green marker a run would, and exits as told), and puts
fake `ssh`, `rsync` and `docker` first on PATH: `ssh` answers the script's three remote steps (prepare and lock, run,
release) from what it reads on stdin, `rsync` copies the fake remote's reports back, `docker` records the report merge.
"""

import os
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path

import pytest

import pipeline

SCRIPT = Path(__file__).resolve().parents[1] / "e2e-split.sh"
SSH = "ssh -o BatchMode=yes -o ConnectTimeout=5 -o ServerAliveInterval=30"

STUB_RUN_ALL_CHECKS = """#!/usr/bin/env bash
printf 'local %s %s %s %s\\n' "$PIPELINE_STAGE" "${E2E_SHARD:-}" "${E2E_TIER:-}" "${E2E_ADMIN_PART:-}" >>"$SPLIT_LOG"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
if [[ -n "${E2E_SHARD:-}" ]]; then
    mkdir -p "$root/reports/blob/e2e"
    echo "${E2E_SHARD}" >"$root/reports/blob/e2e/report-${E2E_SHARD%%[-/]*}.zip"
fi
if [[ "${FAKE_LOCAL_RC:-0}" == 0 ]]; then
    mkdir -p "$root/reports/pipeline" && echo '{}' >"$root/reports/pipeline/green-$PIPELINE_STAGE.json"
fi
exit "${FAKE_LOCAL_RC:-0}"
"""

FAKE_SSH = """#!/usr/bin/env bash
script=$(cat)
printf 'ssh %s\\n' "$*" >>"$SPLIT_LOG"
if [[ -z "$script" && "${*: -1}" == true ]]; then
    [[ " $* " == *" ${FAKE_HANG_HOST:-none} "* ]] && exit 255
    exit 0
fi
case "$script" in
*"command -v docker"*)
    [[ " $* " == *" down "* ]] && exit 255
    exit "${FAKE_PREPARE_RC:-0}"
    ;;
*run-all-checks.sh*)
    args=" $* "
    host=${args%% bash -s *} host=${host##* }
    rm -f "$FAKE_REMOTE/finished-$host"
    echo "remote line"
    mkdir -p "$FAKE_REMOTE/reports/blob/e2e" && echo remote >"$FAKE_REMOTE/reports/blob/e2e/report-1.zip"
    if [[ "$host" == "${FAKE_HANG_HOST:-}" ]]; then
        sleep 30
    fi
    if [[ "$host" == "${FAKE_VANISH_HOST:-}" ]]; then
        exit 1
    fi
    echo "${FAKE_RUN_RC:-0}" >"$FAKE_REMOTE/finished-$host"
    exit "${FAKE_RUN_RC:-0}"
    ;;
*) exit 0 ;;
esac
"""

FAKE_RSYNC = """#!/usr/bin/env bash
printf 'rsync %s\\n' "${*: -2}" >>"$SPLIT_LOG"
source=${*: -2:1}
if [[ "$source" == *:*/reports/ ]]; then
    [[ "${source%%:*}" == "${FAKE_RSYNC_FAIL_HOST:-}" ]] && exit 12
    cp -r "$FAKE_REMOTE/reports/." "${*: -1}"
    rm -f "${*: -1}/split-finished"
    if [[ -f "$FAKE_REMOTE/finished-${source%%:*}" ]]; then
        cp "$FAKE_REMOTE/finished-${source%%:*}" "${*: -1}/split-finished"
    fi
fi
"""

FAKE_TUTTI = """#!/usr/bin/env bash
[[ "${FAKE_TUTTI_RC:-0}" == 0 ]] && { echo "$2"; exit 0; }
echo "tutti: may-run: refused: $2: paused by the owner" >&2
exit "$FAKE_TUTTI_RC"
"""

FAKE_DOCKER = """#!/usr/bin/env bash
if [[ "$1 $2" == "image inspect" ]]; then
    printf '%s\\n' "${FAKE_LABEL:-}"
    exit 0
fi
printf 'docker %s %s\\n' "${*: -2:1}" "${*: -1}" >>"$SPLIT_LOG"
ls "${*: -1}" >>"$SPLIT_LOG"
exit "${FAKE_DOCKER_RC:-0}"
"""


@dataclass
class Split:
    root: Path
    log: Path
    env: dict[str, str]

    def run(self, **env: str) -> subprocess.CompletedProcess[str]:
        return self.run_without("", **env)

    def run_without(self, unset: str, **env: str) -> subprocess.CompletedProcess[str]:
        """Runs the script with `env`, and without the variable `unset` (empty: none)."""
        return subprocess.run(
            ["bash", str(self.root / "scripts/ci/e2e-split.sh")],
            env={name: value for name, value in {**self.env, **env}.items() if name != unset},
            capture_output=True,
            text=True,
            check=False,
            timeout=60,
        )

    def calls(self) -> list[str]:
        return self.log.read_text(encoding="utf-8").splitlines() if self.log.exists() else []


def executable(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    path.chmod(0o755)


@pytest.fixture
def split(tmp_path: Path) -> Split:
    root = tmp_path / "repo"
    (root / "scripts/ci").mkdir(parents=True)
    shutil.copy(SCRIPT, root / "scripts/ci/e2e-split.sh")
    executable(root / "scripts/ci/run-all-checks.sh", STUB_RUN_ALL_CHECKS)
    executable(root / "scripts/ci/build-and-test.sh", 'printf "build\\n" >>"$SPLIT_LOG"\n')
    for name, text in (("ssh", FAKE_SSH), ("rsync", FAKE_RSYNC), ("docker", FAKE_DOCKER), ("tutti", FAKE_TUTTI)):
        executable(tmp_path / "bin" / name, text)
    (tmp_path / "remote").mkdir()
    # A quiet machine unless a test says otherwise (local_busy reads these instead of /proc/loadavg and nproc).
    (tmp_path / "quiet-loadavg").write_text("0.50 0.50 0.50 1/100 1\n", encoding="utf-8")
    env = {
        "HCM_SPLIT_LOADAVG": str(tmp_path / "quiet-loadavg"),
        "HCM_SPLIT_CPUS": "16",
        "PATH": f"{tmp_path / 'bin'}{os.pathsep}{os.environ['PATH']}",
        "HOME": str(tmp_path),
        "SPLIT_LOG": str(tmp_path / "split.log"),
        "FAKE_REMOTE": str(tmp_path / "remote"),
        "HCM_SPLIT_HOST": "nuc",
    }
    return Split(root=root, log=tmp_path / "split.log", env=env)


def source_and_call(function: str, *args: str) -> str:
    command = f'source "{SCRIPT}" && {function} "$@"'
    return subprocess.run(["bash", "-c", command, "bash", *args], capture_output=True, text=True, check=True).stdout.strip()


@pytest.mark.parametrize("stage", pipeline.all_stage_names())
def test_happy_path_the_playwright_stages_follow_the_pipeline_registry(stage: str) -> None:
    expected = [simple for simple in pipeline.expand_stage(stage) if any(gate.startswith("playwright") for gate in pipeline.STAGES[simple])]

    assert source_and_call("playwright_stages", stage).split() == expected


@pytest.mark.parametrize(
    ("first", "last", "total", "expected"),
    [("1", "1", "3", "1/3"), ("2", "3", "3", "2-3/3"), ("1", "2", "6", "1-2/6"), ("5", "5", "5", "5/5")],
)
def test_happy_path_a_part_is_one_shard_or_a_range(first: str, last: str, total: str, expected: str) -> None:
    assert source_and_call("shard_range", first, last, total) == expected


def test_happy_path_the_split_runs_one_part_here_and_the_other_on_the_host(split: Split) -> None:
    result = split.run(PIPELINE_STAGE="e2e", E2E_TIER="fn,tour")

    assert result.returncode == 0, result.stdout + result.stderr
    lines = result.stdout.splitlines()
    verdict = "[SUCCESS] stage 'e2e' passed (reports/pipeline/green-e2e.json; Playwright split: 4-5/5 here, 1-3/5 on nuc,"
    assert lines[-1].startswith(verdict)
    assert "[nuc] remote line" in lines
    calls = split.calls()
    assert calls[0] == f"{SSH} nuc bash -s -- hcm-ci"
    assert calls[1] == "build"
    assert calls[2] == f"rsync {split.root}/ nuc:hcm-ci/"
    assert "local e2e 4-5/5 fn,tour duration" in calls
    assert f"{SSH} nuc bash -s -- hcm-ci 1-3/5 duration tier=fn,tour hcm-quality:local commit= e2e" in calls
    merge = calls.index(f"docker junit {split.root}/reports/split/merge/e2e")
    assert sorted(calls[merge + 1 : merge + 3]) == ["report-1.zip", "report-4.zip"]
    assert (split.root / "reports/pipeline/green-e2e.json").is_file()
    assert (split.root / "reports/split/nuc/blob/e2e/report-1.zip").is_file()
    assert calls[-1] == f"{SSH} nuc bash -s -- hcm-ci"


def test_happy_path_all_gives_the_host_two_of_three_parts_of_both_playwright_stages(split: Split) -> None:
    result = split.run(PIPELINE_STAGE="all", HCM_SPLIT_HOST="ci@nuc.lan", HCM_SPLIT_DIR="work/hcm")

    assert "[split] stage 'all': 3/3 here, 1-2/3 on ci@nuc.lan (e2e tour-matrix; admin part duration here, duration there)" in result.stdout
    assert "local all 3/3  duration" in split.calls()
    assert f"{SSH} ci@nuc.lan bash -s -- work/hcm 1-2/3 duration tier= hcm-quality:local commit= e2e tour-matrix" in split.calls()


@pytest.mark.parametrize(("stage", "parts"), [("e2e", "2:3"), ("tour-matrix", "2:3"), ("quality", "1:2"), ("all", "1:2")])
def test_happy_path_each_stage_splits_by_its_measured_default(stage: str, parts: str) -> None:
    assert source_and_call("default_parts", stage) == parts


def test_happy_path_the_parts_can_be_chosen(split: Split) -> None:
    result = split.run(PIPELINE_STAGE="tour-matrix", HCM_SPLIT_PARTS="1:1")

    assert "[split] stage 'tour-matrix': 2/2 here, 1/2 on nuc (tour-matrix; admin part duration here, duration there)" in result.stdout


@pytest.mark.parametrize(
    ("env", "reason"),
    [
        ({"PIPELINE_STAGE": "static"}, "no Playwright run in it"),
        ({"PIPELINE_STAGE": "e2e", "HCM_SPLIT_HOST": ""}, "HCM_SPLIT_HOST is empty"),
        (
            {"PIPELINE_STAGE": "e2e", "HCM_SPLIT_DIR": "a dir; rm -rf"},
            "HCM_SPLIT_HOST, HCM_SPLIT_DIR or E2E_TIER has characters this script does not pass on",
        ),
        ({"PIPELINE_STAGE": "e2e", "HCM_SPLIT_PARTS": "0:2"}, "HCM_SPLIT_PARTS must be <here>:<remote>, got '0:2'"),
        ({"PIPELINE_STAGE": "e2e", "FAKE_TUTTI_RC": "3"}, "Tutti refuses nuc (tutti: may-run: refused: nuc: paused by the owner)"),
        ({"PIPELINE_STAGE": "e2e", "FAKE_TUTTI_RC": "2", "FAKE_PREPARE_RC": "255"}, "nuc does not answer"),
        ({"PIPELINE_STAGE": "e2e", "FAKE_PREPARE_RC": "3"}, "nuc has no docker or no rsync"),
        ({"PIPELINE_STAGE": "e2e", "FAKE_PREPARE_RC": "4"}, "another split holds nuc (hcm-ci.split-lock)"),
        ({"PIPELINE_STAGE": "e2e", "FAKE_PREPARE_RC": "1"}, "nuc could not prepare hcm-ci (exit 1)"),
    ],
)
def test_bad_path_without_a_usable_host_the_whole_stage_runs_here(split: Split, env: dict[str, str], reason: str) -> None:
    result = split.run(**env)

    assert result.returncode == 0
    assert result.stdout.splitlines()[0] == f"[split] {reason}: stage '{env['PIPELINE_STAGE']}' runs here only"
    assert [call for call in split.calls() if call.startswith("local")] == [f"local {env['PIPELINE_STAGE']}   "]


def test_bad_path_a_failed_remote_part_fails_the_stage_and_drops_the_marker(split: Split) -> None:
    result = split.run(PIPELINE_STAGE="e2e", FAKE_RUN_RC="1")

    assert result.returncode == 1
    assert result.stdout.splitlines()[-1].startswith("[FAILURE] stage 'e2e' failed: here (exit 0), nuc (exit 1), report merge (exit 0)")
    assert "[split] nuc: exit 1 after" in result.stdout
    assert f"docker junit,html {split.root}/reports/split/merge/e2e" in split.calls()
    assert not (split.root / "reports/pipeline/green-e2e.json").exists()


def test_bad_path_a_failed_local_part_or_merge_fails_the_stage(split: Split) -> None:
    local = split.run(PIPELINE_STAGE="e2e", FAKE_LOCAL_RC="1")
    merge = split.run(PIPELINE_STAGE="e2e", FAKE_DOCKER_RC="1")

    assert local.stdout.splitlines()[-1].startswith("[FAILURE] stage 'e2e' failed: here (exit 1), nuc (exit 0), report merge (exit 0)")
    assert merge.stdout.splitlines()[-1].startswith("[FAILURE] stage 'e2e' failed: here (exit 0), nuc (exit 0), report merge (exit 1)")


def test_bad_path_a_dropped_connection_runs_the_remote_part_here(split: Split) -> None:
    result = split.run(PIPELINE_STAGE="e2e", FAKE_RUN_RC="255")

    assert result.returncode == 0, result.stdout
    assert "[split] nuc dropped out (exit 255, no finished part came back): its part (1-3/5) runs again" in result.stdout
    assert "[split] running the part of nuc (1-3/5) here" in result.stdout
    assert [call for call in split.calls() if call.startswith("local")] == ["local e2e 4-5/5  duration", "local e2e 1-3/5  duration"]
    merge = split.calls().index(f"docker junit {split.root}/reports/split/merge/e2e")
    assert sorted(split.calls()[merge + 1 : merge + 3]) == ["report-1.zip", "report-4.zip"]


def test_happy_path_one_host_can_keep_the_older_dealing_of_admin_projects(split: Split) -> None:
    result = split.run(PIPELINE_STAGE="e2e", HCM_SPLIT_ADMIN="projects")

    assert "(e2e; admin part 3/3 here, 1-2/3 there)" in result.stdout
    assert "local e2e 4-5/5  3/3" in split.calls()


def test_happy_path_several_hosts_each_take_a_part_by_weight_with_their_own_shell(split: Split) -> None:
    result = split.run(PIPELINE_STAGE="e2e", HCM_SPLIT_HOSTS="pc:4 nuc", HCM_SPLIT_RSH_pc="ssh -p 2222")

    assert result.returncode == 0, result.stdout + result.stderr
    assert "[split] stage 'e2e': 6-7/7 here, 1-4/7 on pc, 5/7 on nuc (e2e; admin part duration here, duration there)" in result.stdout
    calls = split.calls()
    assert f"ssh -p 2222 {SSH[4:]} pc bash -s -- hcm-ci 1-4/7 duration tier= hcm-quality:local commit= e2e" in calls
    assert f"{SSH} nuc bash -s -- hcm-ci 5/7 duration tier= hcm-quality:local commit= e2e" in calls
    assert "local e2e 6-7/7  duration" in calls
    assert result.stdout.splitlines()[-1].startswith("[SUCCESS] stage 'e2e' passed")
    assert "Playwright split: 6-7/7 here, 1-4/7 on pc, 5/7 on nuc," in result.stdout.splitlines()[-1]


def test_bad_path_a_host_that_does_not_answer_takes_no_part_and_the_others_share_the_run(split: Split) -> None:
    result = split.run(PIPELINE_STAGE="e2e", HCM_SPLIT_HOSTS="down:3 nuc:3")

    assert "[split] down does not answer: it takes no part" in result.stdout
    assert "[split] stage 'e2e': 4-5/5 here, 1-3/5 on nuc (e2e; admin part duration here, duration there)" in result.stdout


@pytest.mark.parametrize(
    ("env", "reason"),
    [
        ({"HCM_SPLIT_HOSTS": "down down:2"}, "no host of HCM_SPLIT_HOSTS can take a part"),
        ({"HCM_SPLIT_HOSTS": "nuc:0"}, "HCM_SPLIT_HOSTS must be 'host[:weight] ...', got 'nuc:0'"),
    ],
)
def test_bad_path_without_a_usable_host_of_several_the_stage_runs_here(split: Split, env: dict[str, str], reason: str) -> None:
    result = split.run(PIPELINE_STAGE="e2e", **env)

    assert result.returncode == 0
    assert f"[split] {reason}: stage 'e2e' runs here only" in result.stdout


def test_bad_path_a_failed_host_of_several_is_named_in_the_verdict(split: Split) -> None:
    result = split.run(PIPELINE_STAGE="e2e", HCM_SPLIT_HOSTS="pc:4 nuc", FAKE_RUN_RC="1")

    assert result.returncode == 1
    assert result.stdout.splitlines()[-1].startswith("[FAILURE] stage 'e2e' failed: here (exit 0), pc nuc (exit 1), report merge (exit 0)")


def test_happy_path_the_image_is_built_here_and_copied_to_a_host_whose_label_differs(split: Split) -> None:
    result = split.run(PIPELINE_STAGE="e2e", FAKE_LABEL="abc")

    assert result.returncode == 0, result.stdout + result.stderr
    assert "[split] copying hcm-quality:local to nuc (its label none, here abc)" in result.stdout
    calls = split.calls()
    assert calls.index("build") < calls.index("docker save hcm-quality:local")
    assert f"{SSH} nuc gunzip | docker load" in calls


def test_happy_path_the_host_runs_the_image_chosen_here(split: Split) -> None:
    result = split.run(PIPELINE_STAGE="e2e", HCM_IMAGE="hcm-quality:next", FAKE_LABEL="abc")

    assert result.returncode == 0, result.stdout + result.stderr
    assert f"{SSH} nuc bash -s -- hcm-ci 1-3/5 duration tier= hcm-quality:next commit= e2e" in split.calls()
    assert "export HCM_IMAGE=$5" in SCRIPT.read_text(encoding="utf-8")


def test_happy_path_the_host_stamps_its_build_with_the_commit_here(split: Split) -> None:
    git = ["git", "-C", str(split.root), "-c", "user.name=test", "-c", "user.email=test@example.invalid"]
    subprocess.run([*git, "init", "-q"], check=True)
    subprocess.run([*git, "commit", "-q", "--allow-empty", "-m", "first"], check=True)
    head = subprocess.run([*git, "rev-parse", "HEAD"], check=True, capture_output=True, text=True).stdout.strip()

    result = split.run(PIPELINE_STAGE="e2e")

    assert result.returncode == 0, result.stdout + result.stderr
    assert f"{SSH} nuc bash -s -- hcm-ci 1-3/5 duration tier= hcm-quality:local commit={head} e2e" in split.calls()


def test_bad_path_without_a_labelled_image_here_nothing_is_copied(split: Split) -> None:
    result = split.run(PIPELINE_STAGE="e2e")

    assert result.returncode == 0, result.stdout + result.stderr
    assert "copying" not in result.stdout
    assert "docker save hcm-quality:local" not in split.calls()


@pytest.mark.parametrize(
    ("stage", "line"),
    [
        ("all", "[split] stage 'all': 20-24/24 here, 1-10/24 on w5090, 11-19/24 on nuc (e2e tour-matrix;"),
        ("e2e", "[split] stage 'e2e': 21-28/28 here, 1-10/28 on w5090, 11-20/28 on nuc (e2e;"),
    ],
)
def test_happy_path_by_default_the_stage_splits_with_w5090_and_the_nuc_by_measured_shares(split: Split, stage: str, line: str) -> None:
    result = split.run_without("HCM_SPLIT_HOST", PIPELINE_STAGE=stage)

    assert result.returncode == 0, result.stdout + result.stderr
    assert line in result.stdout
    assert f"[SUCCESS] stage '{stage}' passed" in result.stdout


def test_bad_path_by_default_a_refused_host_takes_no_part_and_the_others_share_the_run(split: Split) -> None:
    result = split.run_without("HCM_SPLIT_HOST", PIPELINE_STAGE="all", HCM_SPLIT_RSH_w5090="ssh", FAKE_PREPARE_RC="4")

    assert "[split] another split holds w5090 (hcm-ci.split-lock): it takes no part" in result.stdout
    assert "no host of HCM_SPLIT_HOSTS can take a part" in result.stdout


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
