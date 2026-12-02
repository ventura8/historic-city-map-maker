"""Windows' free commit memory under WSL (docs/research/M26-governor.md §3, *The host's memory*): a step down before Windows runs short.

WSL's Linux is a VM whose memory Windows commits as the Linux uses it. When the other programs of the computer (the owner's
2026-12-02: a VHS restorer's processes at 14 GB each) and the VM together reach Windows' commit limit (RAM plus the page file), Windows
cannot give the VM more and stops it, and the job with it. The starter reads Windows' free commit memory and says it in the host
hints with the owner's thresholds (`HCM_COMMIT_QUIET_MB`, `HCM_COMMIT_PAUSE_MB` in the service's environment): under the quiet
threshold the worker is at most quiet (a smaller GDAL cache and warp memory, so it gives memory back and takes no more), under the
pause threshold it pauses (the running step waits and grows no further). It steps back up only `RESUME_MARGIN_MB` above a threshold.
"""

from typing import Final

from hcm_pipeline.governor.signals import Commit, Profile

RESUME_MARGIN_MB: Final = 2 * 1024
RANK: Final[dict[Profile, int]] = {"paused": 0, "quiet": 1, "full": 2}


def commit_cap(commit: Commit | None, was: Profile | None) -> Profile | None:
    """The most this computer may run at for Windows' memory (None: no limit, or nothing known). `was`: the last tick's cap."""
    if commit is None:
        return None
    if commit.free_mb < commit.pause_mb + _margin(was == "paused"):
        return "paused"
    return "quiet" if commit.free_mb < commit.quiet_mb + _margin(was is not None) else None


def _margin(held: bool) -> int:
    """The margin a cap already in force needs before it lifts."""
    return RESUME_MARGIN_MB if held else 0


def lower(profile: Profile, cap: Profile) -> Profile:
    """The lower of a profile and a cap."""
    return profile if RANK[profile] <= RANK[cap] else cap
