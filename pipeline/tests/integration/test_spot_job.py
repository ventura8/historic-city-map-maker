"""A SPOT import end to end against the loopback fakes (docs/research/M32-spot.md §5): the scene found again in CNES's catalogue, its zip
downloaded with the owner's key, its grey band calibrated as a declassified frame is."""

import io
from collections.abc import Callable
from http import HTTPStatus
from pathlib import Path
from typing import Final

import httpx
import pytest
from hcm_pipeline.contract import Errors
from hcm_pipeline.model import Timestamp
from hcm_pipeline.runner import RunOutcome
from hcm_pipeline.secrets import E2E_GEODES_KEY, SecretUnavailableError
from hcm_pipeline.spot.fetch import MAX_WAITS
from hcm_pipeline.spot.geodes import MAX_HOPS, SEARCH_PATH
from hcm_pipeline.steps.fetch import URL_ATTEMPTS

from tests.fakes.http import FakeHttpServer, Reply, Request
from tests.fakes.world import CITY, JOB_ID, NOW, PipelineWorld, dig
from tests.integration.spotting import seed_spot
from tests.synthetic.scenes import render_frame
from tests.synthetic.spot import FILE_PATH, SpotZip, search_answer, spot_item, spot_zip

CHECKPOINT: Final = f"work/{CITY}/{JOB_ID}/fetch.checkpoint.json"


def deliver(world: PipelineWorld, folder: Path, spec: SpotZip | None = None, kept: int = 1) -> bytes:
    """CNES's catalogue and file: the synthetic world's frame as a SPOT zip, given only for the owner's key."""
    data = spot_zip(render_frame(world.scene.world, world.scene.truth), folder, spec, kept)
    world.http.route("POST", SEARCH_PATH, lambda _request: Reply.json(search_answer(spot_item(world.http.url(FILE_PATH), data))))

    def send(request: Request) -> Reply:
        known = request.headers.get("x-api-key") == E2E_GEODES_KEY
        return Reply(HTTPStatus.OK, data, "application/zip") if known else Reply(HTTPStatus.FORBIDDEN)

    world.http.route("GET", FILE_PATH, send)
    return data


def answer_file(world: PipelineWorld, status: int) -> None:
    world.http.route("GET", FILE_PATH, lambda _request: Reply(status))


def failure(world: PipelineWorld) -> object:
    return dig(world.job(), "error", "code")


def test_happy_path_a_spot_scene_is_calibrated_and_waits_for_approval(
    world: PipelineWorld, tmp_path: Path, log_stream: io.StringIO
) -> None:
    """Scenarios: S-P36-HAPPY"""
    seed_spot(world)
    deliver(world, tmp_path / "spot")

    assert world.run() is RunOutcome.DONE, world.job().get("error")

    version = world.version()
    assert (world.job()["status"], version["state"]) == ("awaiting_approval", "awaiting_approval")
    assert dig(version, "georef", "method") == "auto"
    rmse = dig(version, "georef", "checkpointRmseM")
    assert isinstance(rmse, float)
    assert rmse < 15
    assert (dig(version, "output", "minzoom"), dig(version, "output", "maxzoom")) == (8, 15)
    assert world.gcs.names("usgs-raw/") == []
    assert E2E_GEODES_KEY not in world.everything_written(log_stream)


def test_happy_path_the_red_band_of_a_multispectral_scene_is_the_one_calibrated(world: PipelineWorld, tmp_path: Path) -> None:
    """Scenarios: S-P36-HAPPY-RED"""
    seed_spot(world)
    deliver(world, tmp_path / "spot", SpotZip(bands=("XS1", "XS2", "XS3")), kept=2)

    world.run()

    assert world.version()["state"] == "awaiting_approval"


@pytest.mark.parametrize(
    ("status", "code"),
    [(HTTPStatus.FORBIDDEN, Errors.GEODES_KEY_REFUSED), (HTTPStatus.NOT_FOUND, Errors.GEODES_BAD_FILE)],
)
def test_bad_path_a_refused_key_or_a_missing_file_says_so(world: PipelineWorld, tmp_path: Path, status: int, code: str) -> None:
    """Scenarios: S-P36-BAD-KEY"""
    seed_spot(world)
    deliver(world, tmp_path / "spot")
    answer_file(world, status)

    world.run()

    assert failure(world) == code


@pytest.mark.parametrize(
    "spec", [SpotZip(record=False), SpotZip(named=""), SpotZip(named="../IMAGERY.TIF"), SpotZip(named="LEGAL.XML"), None]
)
def test_bad_path_a_zip_that_is_no_spot_scene_fails_and_is_deleted(world: PipelineWorld, tmp_path: Path, spec: SpotZip | None) -> None:
    """Scenarios: S-P36-BAD-FILE"""
    seed_spot(world)
    deliver(world, tmp_path / "spot", spec)
    if spec is None:
        junk = b"not a zip"
        world.http.route("POST", SEARCH_PATH, lambda _request: Reply.json(search_answer(spot_item(world.http.url(FILE_PATH), junk))))
        world.http.serve(FILE_PATH, junk)

    world.run()

    assert failure(world) == Errors.GEODES_BAD_FILE
    assert world.gcs.names("usgs-raw/") == []


@pytest.mark.parametrize(
    ("status", "reason"),
    [
        (HTTPStatus.ACCEPTED, "geodes-preparing"),
        (HTTPStatus.SERVICE_UNAVAILABLE, "geodes-preparing"),
        (HTTPStatus.TOO_MANY_REQUESTS, "rate-limited"),
    ],
)
def test_bad_path_a_scene_cnes_cannot_send_yet_waits_half_an_hour(world: PipelineWorld, tmp_path: Path, status: int, reason: str) -> None:
    """Scenarios: S-P36-BAD-TAPE"""
    seed_spot(world)
    deliver(world, tmp_path / "spot")
    answer_file(world, status)

    world.run()

    job = world.job()
    assert (job["status"], job["waitReason"], job["retryAt"]) == ("waiting_usgs", reason, Timestamp.at(NOW + 1800))


def test_bad_path_after_a_day_of_waiting_the_archive_is_said_not_to_answer(world: PipelineWorld, tmp_path: Path) -> None:
    seed_spot(world)
    deliver(world, tmp_path / "spot")
    answer_file(world, HTTPStatus.ACCEPTED)
    local = tmp_path / "checkpoint.json"
    local.write_text(f'{{"waits": {MAX_WAITS}}}', encoding="utf-8")
    world.services().objects.upload_file(local, CHECKPOINT, "application/json")

    world.run()

    assert failure(world) == Errors.GEODES_UNAVAILABLE

    # Retry queues the same job with the same work files: it waits again instead of failing at the first answer.
    seed_spot(world)
    world.run()

    assert world.job()["waitReason"] == "geodes-preparing"


def test_bad_path_without_a_saved_key_nothing_is_asked_of_cnes(world: PipelineWorld) -> None:
    class NoSecrets:
        def read(self, name: str) -> str:
            raise SecretUnavailableError(name)

    world.secrets = NoSecrets()
    seed_spot(world)

    world.run()

    assert failure(world) == Errors.GEODES_NOT_CONFIGURED


def test_bad_path_a_file_that_is_not_the_announced_one_is_deleted(world: PipelineWorld, tmp_path: Path) -> None:
    seed_spot(world)
    data = deliver(world, tmp_path / "spot")
    world.http.serve(FILE_PATH, bytes(len(data)))

    world.run()

    assert failure(world) == Errors.DOWNLOAD_INCOMPLETE
    assert world.gcs.names("usgs-raw/") == []


def _catalogue(answer: Callable[[PipelineWorld], Reply]) -> Callable[[PipelineWorld], None]:
    return lambda world: world.http.route("POST", SEARCH_PATH, lambda _request: answer(world))


@pytest.mark.parametrize(
    ("answer", "expected"),
    [
        (_catalogue(lambda _world: Reply.json(search_answer())), Errors.GEODES_BAD_FILE),
        (
            _catalogue(lambda world: Reply.json(search_answer(spot_item(world.http.url(FILE_PATH), b"x", "another")))),
            Errors.GEODES_BAD_FILE,
        ),
        (_catalogue(lambda _world: Reply.json(search_answer(spot_item("https://elsewhere.example/a", b"x")))), Errors.GEODES_BAD_FILE),
        (
            _catalogue(lambda world: Reply.json(search_answer(spot_item(world.http.url(FILE_PATH), b"x", title="scene.tar")))),
            Errors.GEODES_BAD_FILE,
        ),
        (_catalogue(lambda _world: Reply(HTTPStatus.OK, b"<html>", "text/html")), "geodes-preparing"),
    ],
)
def test_bad_path_a_catalogue_without_the_scenes_zip(world: PipelineWorld, answer: Callable[[PipelineWorld], None], expected: str) -> None:
    seed_spot(world)
    answer(world)

    world.run()

    job = world.job()
    assert expected in (job.get("waitReason"), dig(job, "error", "code") if "error" in job else None)


def test_security_the_key_never_follows_a_redirect_to_another_host(world: PipelineWorld, tmp_path: Path) -> None:
    """Scenarios: S-P36-BAD-REDIRECT"""
    seed_spot(world)
    data = deliver(world, tmp_path / "spot")
    seen: list[str | None] = []

    def store(request: Request) -> Reply:
        seen.append(request.headers.get("x-api-key"))
        return Reply(HTTPStatus.OK, data, "application/zip")

    with FakeHttpServer() as elsewhere:
        elsewhere.route("GET", "/signed", store)
        world.http.route("GET", FILE_PATH, lambda _request: Reply(HTTPStatus.FOUND, headers={"Location": elsewhere.url("/signed")}))
        world.run()

    assert seen == [None]
    assert world.version()["state"] == "awaiting_approval"


@pytest.mark.parametrize("status", [HTTPStatus.UNAUTHORIZED, HTTPStatus.FORBIDDEN, HTTPStatus.GONE])
def test_bad_path_an_address_the_storage_refuses_is_asked_again_and_the_key_is_not_blamed(
    world: PipelineWorld, tmp_path: Path, status: int
) -> None:
    """Scenarios: S-P36-BAD-STORAGE"""
    seed_spot(world)
    deliver(world, tmp_path / "spot")
    with FakeHttpServer() as elsewhere:
        elsewhere.route("GET", "/signed", lambda _request: Reply(status))
        world.http.route("GET", FILE_PATH, lambda _request: Reply(HTTPStatus.FOUND, headers={"Location": elsewhere.url("/signed")}))
        world.run()

        assert len(elsewhere.paths("GET")) == URL_ATTEMPTS
    assert (world.job()["status"], world.job()["waitReason"]) == ("waiting_usgs", "geodes-preparing")


def test_happy_path_a_fresh_address_after_a_refused_one_downloads_the_scene(world: PipelineWorld, tmp_path: Path) -> None:
    """Scenarios: S-P36-HAPPY-STORAGE"""
    seed_spot(world)
    data = deliver(world, tmp_path / "spot")
    with FakeHttpServer() as elsewhere:
        elsewhere.enqueue("/signed", Reply(HTTPStatus.FORBIDDEN))
        elsewhere.route("GET", "/signed", lambda _request: Reply(HTTPStatus.OK, data, "application/zip"))
        world.http.route("GET", FILE_PATH, lambda _request: Reply(HTTPStatus.FOUND, headers={"Location": elsewhere.url("/signed")}))
        world.run()

    assert world.version()["state"] == "awaiting_approval"


def test_bad_path_an_endless_redirect_waits(world: PipelineWorld, tmp_path: Path) -> None:
    seed_spot(world)
    deliver(world, tmp_path / "spot")
    hops: list[str] = []

    def again(request: Request) -> Reply:
        hops.append(request.path)
        return Reply(HTTPStatus.FOUND, headers={"Location": world.http.url(FILE_PATH)})

    world.http.route("GET", FILE_PATH, again)
    world.run()

    assert len(hops) == MAX_HOPS
    assert world.job()["waitReason"] == "geodes-preparing"


def test_bad_path_an_unreachable_portal_waits(world: PipelineWorld, monkeypatch: pytest.MonkeyPatch) -> None:
    def unreachable(*_args: object, **_kwargs: object) -> httpx.Response:
        raise httpx.ConnectError("no route")

    monkeypatch.setattr(world.clients[1], "send", unreachable)
    seed_spot(world)

    world.run()

    assert world.job()["waitReason"] == "geodes-preparing"
