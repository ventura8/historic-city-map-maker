"""scripts/ci/e2e-split.sh: a stage's Playwright runs split between this machine and others over ssh (the fakes: splitutil.py)."""

import subprocess

import pytest
from splitutil import SCRIPT, SSH, Split, source_and_call

import pipeline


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
