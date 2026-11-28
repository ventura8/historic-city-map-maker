"""Pair this worker from another browser. Only the public display code reaches the page and log."""

import contextlib
import re
import secrets
from collections.abc import Callable, Mapping
from pathlib import Path

from hcm_pipeline.durable import write_atomic
from hcm_pipeline.log import get_logger
from hcm_pipeline.worker.api import HELLO, RevokedError, WorkerApi, WorkerApiError
from hcm_pipeline.worker.session import Session
from hcm_pipeline.worker.state import WorkerState

LOG = get_logger("worker.device")
DISPLAY = re.compile(r"[0-9a-f]{6}-[0-9]{5}")


class DevicePairing:
    def __init__(self, api: WorkerApi, session: Session, state: WorkerState, path: Path, hello: Callable[[], Mapping[str, object]]) -> None:
        self.accept_hello: Callable[[Mapping[str, object]], None] = lambda _: None
        self._api = api
        self._session = session
        self._state = state
        self._path = path
        self._hello = hello
        self._resuming = self._path.is_file()
        self._proof = self._load()

    def _load(self) -> str:
        try:
            value = self._path.read_text("ascii")
        except OSError, ValueError:
            value = ""
        return value if re.fullmatch(r"[0-9a-f]{64}", value) else secrets.token_hex(32)

    def poll(self) -> bool:
        hello = self._hello()
        request = {key: hello[key] for key in ("cityId", "workerId", "version")}
        try:
            answer = self._api.call("worker-device", {**request, "deviceCredential": self._proof}, anonymous=True)
            return self._answer(answer, hello)
        except RevokedError as error:
            self._state.device_code = None
            self._state.failed(error.code)
            return True
        except WorkerApiError as error:
            self._state.failed(error.code)
            return False

    def _answer(self, answer: Mapping[str, object], hello: Mapping[str, object]) -> bool:
        if answer.get("state") == "ready":
            self.accept_hello(self._api.call(HELLO, hello, device=self._proof))
            self._session.begin_device(self._proof)
            self._state.device_code = None
            self._state.failed(None)
            return True
        code = answer.get("code")
        if isinstance(code, str) and DISPLAY.fullmatch(code):
            self._display(code)
            return False
        return self._expired()

    def _expired(self) -> bool:
        self._state.device_code = None
        self.forget()
        if self._resuming:
            self._resuming = False
            self._proof = secrets.token_hex(32)
            return False
        self._state.failed("deviceExpired")
        return True

    def forget(self) -> None:
        with contextlib.suppress(OSError):
            self._path.unlink(missing_ok=True)

    def _display(self, code: str) -> None:
        self._resuming = False
        if code != self._state.device_code:
            try:
                write_atomic(self._path, self._proof, 0o600)
            except OSError:
                LOG.warning("cannot save the pairing for this computer; make the work folder writable and restart the worker")
                return
            LOG.info("Add another computer: enter pairing code %s in the map admin within ten minutes", code)
        self._state.device_code = code
        self._state.failed(None)
