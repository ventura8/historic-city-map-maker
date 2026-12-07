"""The profile the owner chose for this computer from another one (docs/research/M26-governor.md §6, *Another computer's profile*).

The admin's list of computers calls `worker.manage` `profile`; the server keeps the wanted profile on this worker's document, and each
`worker.claim` answers it as `profile` (`{chosen, at}`, the server's time). The worker applies it to the governor, which keeps it in
`governor.json` like the choice made on this computer's own page, and says the `at` it handled with its next claim (`profileSeen`), so
the server drops the wish and the admin stops saying "Applies within a minute". The later choice wins: a wish older than the choice made
on this computer's page is not applied (but is still said as handled), and the same wish is never applied twice (after a restart too,
because the governor keeps the time of its choice).
"""

from collections.abc import Mapping
from typing import Protocol

from hcm_pipeline.governor.policy import Choice
from hcm_pipeline.log import get_logger
from hcm_pipeline.worker.pausing import epoch_of

LOG = get_logger("remote-profile")


class Chooser(Protocol):
    """What the profile is applied to (`Governor`)."""

    @property
    def choice(self) -> Choice: ...

    def choose(self, chosen: object, battery_allowed: object = None, at: float | None = None) -> bool: ...


class RemoteProfile:
    def __init__(self, governor: Chooser) -> None:
        self._governor = governor
        # The `at` of the last wish handled (applied, or older than this computer's own choice), said with each claim until a newer one.
        self.seen: str | None = None

    def word(self) -> dict[str, object]:
        """The claim's `profileSeen`, once a wish was handled."""
        return {} if self.seen is None else {"profileSeen": self.seen}

    @staticmethod
    def _wish(answer: Mapping[str, object]) -> tuple[str, float, object] | None:
        """The answer's `profile` as (its `at` text, that time in epoch seconds, the choice), None when it has none or no time."""
        wanted = answer.get("profile")
        if not isinstance(wanted, dict):
            return None
        at = wanted.get("at")
        moment = epoch_of(at)
        # `epoch_of` knows only an ISO text with its zone, so `at` is text once it has a time.
        return None if moment is None else (str(at), moment, wanted.get("chosen"))

    def answered(self, answer: Mapping[str, object]) -> None:
        """Apply the profile a claim's answer carries, unless this computer's own later choice stands."""
        wish = self._wish(answer)
        if wish is None:
            return
        at, moment, chosen = wish
        self.seen = at
        kept = self._governor.choice.at
        if (kept is None or kept < moment) and self._governor.choose(chosen, None, moment):
            LOG.info("the owner chose the %s profile for this computer in the admin of another one", chosen)
