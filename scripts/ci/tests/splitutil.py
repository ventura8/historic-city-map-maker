"""The throwaway tree the tests of scripts/ci/e2e-split.sh run it in (test_e2e_split.py, test_e2e_split_hosts.py).

The script is copied beside a stub scripts/ci/run-all-checks.sh (it records the stage, E2E_SHARD, E2E_TIER and E2E_ADMIN_PART it was
given, writes the blob report and green marker a run would, and exits as told), with fake `ssh`, `rsync` and `docker` first on PATH:
`ssh` answers the script's three remote steps (prepare and lock, run, release) from what it reads on stdin, `rsync` copies the fake
remote's reports back, `docker` records the report merge. The `split` fixture (conftest.py) is `make_split` in a temporary folder.
"""

import os
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path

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


def make_split(tmp_path: Path) -> Split:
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
