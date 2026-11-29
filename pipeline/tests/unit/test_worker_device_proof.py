"""A session of this computer's own deletes the saved proof of another computer's pairing (`device.py`, `app.py`)."""

from collections.abc import Iterator
from pathlib import Path

import pytest
from hcm_pipeline.worker.args import Endpoints, WorkerArgs
from hcm_pipeline.worker.worker import Worker

from tests.fakes.documents import MemoryStore
from tests.fakes.http import FakeHttpServer
from tests.fakes.worker_api import PROJECT, FakeWorkerApi
from tests.fakes.world import FakeClock


@pytest.fixture
def api() -> Iterator[FakeWorkerApi]:
    with FakeHttpServer() as server:
        yield FakeWorkerApi(MemoryStore(), server, FakeClock()).install()


def test_happy_path_a_session_deletes_the_saved_proof_of_another_computers_pairing(api: FakeWorkerApi, tmp_path: Path) -> None:
    args = WorkerArgs(
        city="bucharest", project=PROJECT, port=0, work=tmp_path, emulators=True, endpoints=Endpoints.emulated(PROJECT, api.env())
    )
    worker = Worker.build(args, "127.0.0.1", api.clock)
    try:
        proof = tmp_path / f".hcm-session-device-{PROJECT}-bucharest.proof"
        proof.write_text("a" * 64, "ascii")

        assert worker.actions.sign_in(*api.sign_in_tokens(api.clock() + 3600)) is None

        assert not proof.exists()
    finally:
        worker.close()
