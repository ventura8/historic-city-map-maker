"""The profile chosen for this computer in the admin of another one (docs/research/M26-governor.md, *Another computer's profile*)."""

from datetime import UTC, datetime
from pathlib import Path

from hcm_pipeline.governor.governor import load_choice
from hcm_pipeline.governor.policy import Choice
from hcm_pipeline.worker.remote_profile import RemoteProfile

from tests.fakes.machines import SMALL_NO_GPU
from tests.unit.test_governor_loop import _governor

WISH = "2026-12-07T10:00:00.000Z"
WISH_EPOCH = datetime(2026, 12, 7, 10, 0, tzinfo=UTC).timestamp()


class Held:
    """A governor's choice, as `RemoteProfile` sees it."""

    def __init__(self, choice: Choice | None = None) -> None:
        self.choice = choice or Choice()
        self.chosen: list[tuple[object, float | None]] = []

    def choose(self, chosen: object, battery_allowed: object = None, at: float | None = None) -> bool:
        if chosen not in ("auto", "quiet", "full"):
            return False
        self.chosen.append((chosen, at))
        return True


def answer(chosen: object = "quiet", at: object = WISH) -> dict[str, object]:
    return {"job": None, "profile": {"chosen": chosen, "at": at}}


def test_happy_path_a_wish_is_applied_with_the_servers_time_and_said_handled() -> None:
    """Scenarios: S-A141-HAPPY-REMOTE-PROFILE"""
    governor = Held()
    remote = RemoteProfile(governor)

    assert remote.word() == {}
    remote.answered(answer("quiet"))

    assert governor.chosen == [("quiet", WISH_EPOCH)]
    assert remote.word() == {"profileSeen": WISH}


def test_happy_path_the_choice_survives_a_restart_and_is_not_applied_twice(tmp_path: Path) -> None:
    """Scenarios: S-A141-HAPPY-REMOTE-PROFILE"""
    governor, *_ = _governor(tmp_path, SMALL_NO_GPU)
    governor.wall = lambda: WISH_EPOCH - 60
    assert governor.choose("auto") is True
    RemoteProfile(governor).answered(answer("full"))
    assert load_choice(tmp_path) == Choice("full", False, None, "auto", WISH_EPOCH)

    restarted, *_ = _governor(tmp_path, SMALL_NO_GPU)
    again = RemoteProfile(restarted)
    again.answered(answer("quiet"))
    # The same wish (its time equals the kept choice's) is only said handled: a choice made since is not undone.
    assert restarted.choice.chosen == "full"
    assert again.word() == {"profileSeen": WISH}


def test_bad_path_a_later_choice_on_this_computer_wins_over_an_older_wish() -> None:
    """Scenarios: S-A141-BAD-REMOTE-PROFILE"""
    governor = Held(Choice("quiet", at=WISH_EPOCH + 5))
    remote = RemoteProfile(governor)

    remote.answered(answer("full"))

    assert governor.chosen == []
    # Still said handled, so the server drops the wish and the admin stops saying it is on its way.
    assert remote.word() == {"profileSeen": WISH}


def test_bad_path_a_wish_that_is_not_a_profile_or_has_no_time_is_not_applied() -> None:
    """Scenarios: S-A141-BAD-REMOTE-PROFILE"""
    governor = Held()
    remote = RemoteProfile(governor)

    for said in ({"job": None}, {"profile": "full"}, answer("full", "yesterday"), answer("full", 5), answer("paused"), answer(7)):
        remote.answered(said)

    assert governor.chosen == []
    assert remote.word() == {"profileSeen": WISH}
