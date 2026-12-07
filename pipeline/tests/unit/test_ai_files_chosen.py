"""The matcher's files by the owner's "Use the graphics card" (docs/research/M26-governor.md section 6)."""

from pathlib import Path

from hcm_pipeline.worker.ai_files import PINS_CPU, AiFiles, ChosenFiles, load_pins, processor_files

from tests.unit.test_ai_files import good_files, pins_file, serving


def test_happy_path_the_owner_without_the_graphics_card_gets_the_processors_files(tmp_path: Path) -> None:
    """Scenarios: S-A141-HAPPY-CPU-ONLY"""
    asked: list[str] = []
    client = serving(good_files(), asked)
    own = AiFiles(tmp_path / "files", client, pins_file(tmp_path, good_files()))
    cpu_dir = tmp_path / "cpu"
    cpu_dir.mkdir()
    processor = AiFiles(tmp_path / "files", client, pins_file(cpu_dir, good_files()), "lib-cpu")
    processor.image = "worker"
    only = [False]
    chosen = ChosenFiles(own, processor, lambda: only[0])
    ticks: list[int] = []
    chosen.tick = lambda: ticks.append(1)

    assert chosen.image == own.image
    only[0] = True
    assert chosen.image == "worker"
    assert not chosen.ready()
    chosen.ensure()
    assert chosen.ready()
    assert (tmp_path / "files" / "lib-cpu" / "kornia" / "__init__.py").exists()
    assert chosen.tick is processor.tick
    assert own.tick is processor.tick
    assert processor_files(tmp_path / "other", client).image == load_pins(PINS_CPU)[0]
