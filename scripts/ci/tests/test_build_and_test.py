"""build-and-test.sh: an image labelled with its inputs' hash is not built again; anything else is, with buildx or without."""

import os
import re
import shutil
import stat
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "build-and-test.sh"

# A `docker` that records its arguments; `inspect` answers the label in $FAKE_LABEL, `buildx version` fails without $FAKE_BUILDX.
FAKE_DOCKER = """#!/usr/bin/env bash
echo "$*" >>"$FAKE_LOG"
case "$1 $2" in
"image inspect") printf '%s\\n' "${FAKE_LABEL:-}" ;;
"buildx version") [[ -n "${FAKE_BUILDX:-}" ]] ;;
esac
"""


def tree(root: Path) -> None:
    (root / "scripts/ci").mkdir(parents=True)
    shutil.copy(SCRIPT, root / "scripts/ci/build-and-test.sh")
    (root / "docker").mkdir()
    (root / "docker/Dockerfile.quality").write_text("FROM scratch\n", encoding="utf-8")
    (root / ".dockerignore").write_text("*\n!package.json\n!vendor/npm/x/**\n", encoding="utf-8")
    (root / "package.json").write_text("{}\n", encoding="utf-8")
    (root / "vendor/npm/x/lib").mkdir(parents=True)
    (root / "vendor/npm/x/lib/a.js").write_text("a\n", encoding="utf-8")
    (root / "README.md").write_text("not in the context\n", encoding="utf-8")


def run(root: Path, label: str = "", buildx: bool = True) -> list[str]:
    bin_dir = root / "bin"
    bin_dir.mkdir(exist_ok=True)
    docker = bin_dir / "docker"
    docker.write_text(FAKE_DOCKER, encoding="utf-8")
    docker.chmod(docker.stat().st_mode | stat.S_IEXEC)
    log = root / "docker.log"
    log.write_text("", encoding="utf-8")
    env = {**os.environ, "PATH": f"{bin_dir}:{os.environ['PATH']}", "FAKE_LOG": str(log), "FAKE_LABEL": label}
    env.pop("HCM_DOCKER_BUILD_FLAGS", None)
    env.pop("HCM_IMAGE", None)
    if buildx:
        env["FAKE_BUILDX"] = "1"
    subprocess.run(["bash", str(root / "scripts/ci/build-and-test.sh")], check=True, env=env, capture_output=True)
    return log.read_text(encoding="utf-8").splitlines()


def built_hash(calls: list[str]) -> str:
    builds = [call for call in calls if " build " in f" {call} "]
    assert len(builds) == 1
    found = re.search(r"--label hcm\.inputs=([0-9a-f]{64})", builds[0])
    assert found is not None
    return found.group(1)


def test_happy_path_an_image_labelled_with_the_inputs_hash_is_not_built_again(tmp_path: Path) -> None:
    tree(tmp_path)
    hash_ = built_hash(run(tmp_path))
    calls = run(tmp_path, label=hash_)
    assert not any(" build " in f" {call} " for call in calls)


def test_bad_path_a_changed_context_file_or_dockerfile_builds_again(tmp_path: Path) -> None:
    tree(tmp_path)
    first = built_hash(run(tmp_path))
    (tmp_path / "README.md").write_text("outside the context: same hash\n", encoding="utf-8")
    assert built_hash(run(tmp_path, label="stale")) == first
    (tmp_path / "vendor/npm/x/lib/a.js").write_text("b\n", encoding="utf-8")
    second = built_hash(run(tmp_path, label=first))
    assert second != first
    (tmp_path / "docker/Dockerfile.quality").write_text("FROM scratch\nLABEL x=1\n", encoding="utf-8")
    assert built_hash(run(tmp_path, label=second)) != second


@pytest.mark.parametrize(("buildx", "command"), [(True, "buildx build --builder default"), (False, "build --file")])
def test_happy_path_buildx_when_present_else_plain_docker_build(tmp_path: Path, buildx: bool, command: str) -> None:
    tree(tmp_path)
    calls = [call for call in run(tmp_path, buildx=buildx) if "--label" in call]
    assert len(calls) == 1
    assert calls[0].startswith(command)
