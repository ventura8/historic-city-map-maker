"""Shared fixtures of the pipeline tests.

- Every test runs behind the loopback-only firewall (tests/fakes/network.py).
- SIGTERM and SIGINT get their handlers back after every test: the local AI sidecar's `main` installs one that ends the process
  with code 0, and a later test that raises SIGTERM ended the whole run there, green, with a quarter of the tests not run.
- `log_stream`: every test starts with the pipeline's JSON logs going to a fresh in-memory stream
  (never to a stream a previous test closed); request it to read what was logged.
- `fake_m2m`: a fake USGS M2M server on 127.0.0.1:<random port> (tests/fakes/usgs_m2m.py).
- Hypothesis runs the `ci` profile: derandomized, 25 examples, no example database (a run is
  reproducible and writes nothing into the repository), no per-example deadline.
- `signals_restored`: a test that leaves SIGTERM's or SIGINT's handler changed fails, and the handler is put back. A leaked
  handler outlives the test: the matcher's `os._exit(0)` at SIGTERM once ended the whole pytest run with exit 0 at the
  runner's signal test, so every result after it, failures included, went unreported (docs/LESSONS.md).
- `vsicurl_cache_cleared`: GDAL's `/vsicurl/` cache is emptied after every test. It is kept per address inside the process,
  and a later test's fake server on a reused port serves other bytes at the same address: GDAL read them with the earlier
  file's size and blocks (`TIFFReadEncodedTile() failed`, the Landsat job failing on the laptop only; docs/LESSONS.md 808).
- GDAL and OpenCV run on one thread with a fixed seed (docs/research/M3-interfaces.md §5.6: determinism).
- `own_temp_dir`: each pytest-xdist worker (`-n auto`, pipeline/pyproject.toml) gets its own temporary folder, for this
  process (`tempfile`) and the ones it starts (`TMPDIR`): a job's `hcm-<job id>-*` scratch folders are named by the
  job's id, which the tests share, so a test that checks its folders are gone saw another worker's (docs/LESSONS.md).
- `synthetic_scene`: one synthetic USGS scene per session (tests/synthetic/scenes.py); `world`: the pipeline's
  loopback world around it (tests/fakes/world.py), fresh for each test.
"""

import io
import os
import signal
import tempfile
from collections.abc import Iterator
from pathlib import Path

import pytest
from hcm_pipeline.governor.actuate import GATE
from hcm_pipeline.images import deterministic
from hcm_pipeline.log import configure
from hcm_pipeline.raster import gdal
from hcm_pipeline.rasters import configure_gdal
from hypothesis import settings

from tests.fakes.network import block_non_loopback
from tests.fakes.usgs_m2m import FakeM2MServer
from tests.fakes.world import PipelineWorld
from tests.synthetic.scenes import Scene, build_scene

settings.register_profile("ci", derandomize=True, max_examples=25, database=None, deadline=None)
settings.load_profile("ci")


@pytest.fixture(autouse=True)
def block_network(monkeypatch: pytest.MonkeyPatch) -> None:
    block_non_loopback(monkeypatch)


@pytest.fixture(autouse=True)
def stop_signals_restored() -> Iterator[None]:
    before = {number: signal.getsignal(number) for number in (signal.SIGTERM, signal.SIGINT)}
    yield
    for number, handler in before.items():
        signal.signal(number, handler)


@pytest.fixture(autouse=True)
def vsicurl_cache_cleared() -> Iterator[None]:
    yield
    gdal.VSICurlClearCache()


@pytest.fixture(autouse=True)
def log_stream() -> io.StringIO:
    stream = io.StringIO()
    configure(stream)
    return stream


@pytest.fixture(autouse=True)
def signals_restored() -> Iterator[None]:
    before = {number: signal.getsignal(number) for number in (signal.SIGTERM, signal.SIGINT)}
    yield
    leaked = [number.name for number, handler in before.items() if signal.getsignal(number) is not handler]
    for number, handler in before.items():
        signal.signal(number, handler)
    assert not leaked, f"the test left these signal handlers changed: {leaked}"


# A cool, idle computer on mains power with room to spare: what a worker's governor reads in the tests. Each `Worker.build` starts a
# governor on the host's /proc and /sys, and the laptop running a full release check is hot and busy: the governor paused the process's
# GATE and an integration test waited at a checkpoint for ever (test_worker_run, 2026-12-01).
QUIET_HOST: dict[str, str] = {
    "proc/stat": "cpu  0 0 0 100000 0 0 0 0 0 0\n",
    "proc/meminfo": f"MemTotal: {16 * 1024 * 1024} kB\nMemAvailable: {12 * 1024 * 1024} kB\n",
    "sys/class/thermal/thermal_zone0/type": "x86_pkg_temp\n",
    "sys/class/thermal/thermal_zone0/temp": "45000\n",
    "sys/class/power_supply/AC/type": "Mains\n",
}


@pytest.fixture(autouse=True)
def quiet_host(tmp_path_factory: pytest.TempPathFactory, monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    root = tmp_path_factory.mktemp("host")
    for name, text in QUIET_HOST.items():
        path = Path(root, name)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="ascii")
    monkeypatch.setattr("hcm_pipeline.worker.worker.HOST_ROOT", root)
    # The process-wide gate a governor closes: open for every test, whatever an earlier test's governor left.
    GATE.resume()
    yield
    GATE.resume()


@pytest.fixture
def fake_m2m() -> Iterator[FakeM2MServer]:
    with FakeM2MServer() as server:
        yield server


@pytest.fixture(autouse=True, scope="session")
def single_threaded() -> None:
    configure_gdal("1")
    deterministic(0)


@pytest.fixture(autouse=True, scope="session")
def own_temp_dir(tmp_path_factory: pytest.TempPathFactory) -> Iterator[None]:
    folder = str(tmp_path_factory.mktemp("tmp"))
    before = os.environ.get("TMPDIR")
    os.environ["TMPDIR"] = folder
    tempfile.tempdir = folder
    yield
    tempfile.tempdir = None
    os.environ.pop("TMPDIR")
    os.environ.update({} if before is None else {"TMPDIR": before})


@pytest.fixture(scope="session")
def synthetic_scene(tmp_path_factory: pytest.TempPathFactory) -> Scene:
    return build_scene(tmp_path_factory.mktemp("scene"))


@pytest.fixture
def world(synthetic_scene: Scene) -> Iterator[PipelineWorld]:
    with PipelineWorld(synthetic_scene) as fakes:
        yield fakes
