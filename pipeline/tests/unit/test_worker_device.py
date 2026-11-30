"""Pairing a worker from another computer through the callable HTTP boundary."""

import json
import logging
from pathlib import Path

import httpx
import pytest
from hcm_pipeline.worker.api import WorkerApi
from hcm_pipeline.worker.device import DevicePairing
from hcm_pipeline.worker.session import Session
from hcm_pipeline.worker.state import WorkerState


def test_only_the_display_code_reaches_the_page_and_log(
    tmp_path: Path, caplog: pytest.LogCaptureFixture, request: pytest.FixtureRequest
) -> None:
    calls: list[dict[str, object]] = []
    answers = iter([{"state": "waiting", "code": "abcdef-12345"}, {"state": "ready"}, {"pollSeconds": 30}])

    def respond(request: httpx.Request) -> httpx.Response:
        calls.append(json.loads(request.content)["data"])
        return httpx.Response(200, json={"result": next(answers)})

    hello = {"cityId": "bucharest", "workerId": "w-0123456789abcdef", "version": "1.0"}
    with httpx.Client(transport=httpx.MockTransport(respond)) as client:
        session = Session(client, lambda: "", lambda: 0)
        api = WorkerApi(client, lambda name: f"https://example.invalid/{name}", session.bearer, lambda _: None)
        state = WorkerState("bucharest", "demo-hcm", session)
        path = tmp_path / "session.proof"
        device = DevicePairing(api, session, state, path, lambda: hello)
        logger = logging.getLogger("hcm_pipeline.worker.device")
        logger.addHandler(caplog.handler)
        request.addfinalizer(lambda: logger.removeHandler(caplog.handler))
        caplog.set_level("INFO", logger=logger.name)
        assert not device.poll()
        assert state.snapshot()["deviceCode"] == "abcdef-12345"
        assert "abcdef-12345" in caplog.text
        assert device.poll()
        assert session.active
        assert "deviceCode" not in state.snapshot()
        proof = str(calls[0]["deviceCredential"])
        assert proof not in caplog.text
        assert proof not in json.dumps(state.snapshot())
        assert calls[-1] == {"deviceCredential": proof, "payload": hello}
        assert path.stat().st_mode & 0o777 == 0o600


def _device(tmp_path: Path, answers: list[httpx.Response], path: Path | None = None) -> tuple[DevicePairing, WorkerState]:
    replies = iter(answers)
    client = httpx.Client(transport=httpx.MockTransport(lambda _request: next(replies)))
    session = Session(client, lambda: "", lambda: 0)
    api = WorkerApi(client, lambda name: f"https://example.invalid/{name}", session.bearer, lambda _: None)
    state = WorkerState("bucharest", "demo-hcm", session)
    hello = {"cityId": "bucharest", "workerId": "w-0123456789abcdef", "version": "1.0"}
    return DevicePairing(api, session, state, path or tmp_path / "session.proof", lambda: hello), state


def _refused(code: str) -> httpx.Response:
    return httpx.Response(403, json={"error": {"message": "no", "status": "PERMISSION_DENIED", "details": {"code": code}}})


def test_bad_path_a_refusal_is_the_pages_error_and_a_revoked_computer_stops_asking(tmp_path: Path) -> None:
    device, state = _device(tmp_path, [_refused("apiError.worker.refused")])
    assert device.poll() is False
    assert state.snapshot()["lastError"] == "apiError.worker.refused"

    revoked, revoked_state = _device(tmp_path, [_refused("apiError.worker.revoked")])
    assert revoked.poll() is True
    assert revoked_state.snapshot()["lastError"] == "apiError.worker.revoked"
    assert "deviceCode" not in revoked_state.snapshot()


def test_bad_path_an_expired_code_asks_again_once_when_resuming_then_says_it_is_closed(tmp_path: Path) -> None:
    path = tmp_path / "session.proof"
    path.write_text("b" * 64, "ascii")
    closed = httpx.Response(200, json={"result": {"state": "expired"}})
    device, state = _device(tmp_path, [closed, closed], path)
    assert device.poll() is False
    assert not path.exists()
    assert device.poll() is True
    assert state.snapshot()["lastError"] == "deviceExpired"


def test_bad_path_a_proof_that_cannot_be_saved_shows_no_code(tmp_path: Path) -> None:
    waiting = httpx.Response(200, json={"result": {"state": "waiting", "code": "abcdef-12345"}})
    taken = tmp_path / "session.proof"
    taken.mkdir()  # a folder where the proof would go: the write fails
    device, state = _device(tmp_path, [waiting], taken)
    assert device.poll() is False
    assert "deviceCode" not in state.snapshot()
    device.forget()


def test_happy_path_the_same_code_again_is_shown_without_saving_the_proof_twice(tmp_path: Path) -> None:
    waiting = httpx.Response(200, json={"result": {"state": "waiting", "code": "abcdef-12345"}})
    path = tmp_path / "session.proof"
    device, state = _device(tmp_path, [waiting, waiting], path)
    assert device.poll() is False
    saved = path.stat().st_mtime_ns
    path.chmod(0o400)
    assert device.poll() is False
    assert state.snapshot()["deviceCode"] == "abcdef-12345"
    assert path.stat().st_mtime_ns == saved
