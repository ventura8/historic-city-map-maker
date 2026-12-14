"""Scratch storage for a local worker. Developer notes are in docs/research/M7-local-worker.md."""

import shutil
from pathlib import Path
from typing import Final

# The runs' scratch inside the work folder (a dot: no city's id starts so, and the sweep walks only a city's folder).
SCRATCH_DIR: Final = ".scratch"


def clear_scratch(root: Path) -> Path:
    """`root` made and emptied of what an earlier run left (a crash or a power cut: `TemporaryDirectory` never cleaned up)."""
    root.mkdir(parents=True, exist_ok=True)
    for left in root.iterdir():
        if left.is_dir() and not left.is_symlink():
            shutil.rmtree(left, ignore_errors=True)
        else:
            left.unlink(missing_ok=True)
    return root


def free_work_bytes(root: Path) -> int:
    """Bytes available to a job across its work folder and scratch mount."""
    root_free = shutil.disk_usage(root).free
    try:
        scratch_free = shutil.disk_usage(root / SCRATCH_DIR).free
    except FileNotFoundError:
        # Before the first job, scratch will be created on the work filesystem.
        return root_free
    return min(root_free, scratch_free)
