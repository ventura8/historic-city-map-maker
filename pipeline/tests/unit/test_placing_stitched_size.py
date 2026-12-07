"""A stitched picture larger than the server's `help.stitched` takes ends the job with what to do, never a refused write (2026-12-05)."""

from pathlib import Path

import numpy
import pytest
from hcm_pipeline.contract import Errors
from hcm_pipeline.jobs import StepFailedError
from hcm_pipeline.placing import fullres, stitched

from tests.fakes.world import PipelineWorld
from tests.synthetic.town import write_map
from tests.unit.placing_support import series_context


def test_happy_path_a_picture_at_the_limit_fits() -> None:
    """Scenarios: S-P20-HAPPY-STITCHED-SIZE"""
    stitched.fits((stitched.MAX_PX, 12))
    stitched.fits((12, stitched.MAX_PX))


@pytest.mark.parametrize("size", [(stitched.MAX_PX + 1, 12), (12, stitched.MAX_PX + 1)])
def test_bad_path_a_picture_past_the_limit_is_refused_with_its_size(size: tuple[int, int]) -> None:
    with pytest.raises(StepFailedError) as raised:
        stitched.fits(size)
    assert raised.value.code == Errors.STITCHED_TOO_LARGE
    assert raised.value.params == {"width": str(size[0]), "height": str(size[1]), "max": str(stitched.MAX_PX)}


def _grid(sheet: Path, columns: int, rows: int, cell: float) -> fullres.Recorded:
    parts = tuple(
        fullres.Part(sheet, (0, 0, 64, 48), numpy.array([[cell / 64, 0.0, col * cell], [0.0, cell / 64, row * cell], [0.0, 0.0, 1.0]]))
        for row in range(rows)
        for col in range(columns)
        if (row + col) % 2 == 0
    )
    return fullres.Recorded(parts, (round(columns * cell), round(rows * cell * 48 / 64)))


def test_happy_path_a_real_plan_wider_than_100000_px_with_missing_sheets_passes(tmp_path: Path) -> None:
    """Scenarios: S-P20-HAPPY-STITCHED-SIZE"""
    # The 1911-1914 cadastral plan: 20 columns of about 6,500 px, half its cells empty.
    sheet = write_map(tmp_path / "sheet.tif", numpy.full((48, 64, 3), 200, numpy.uint8), grey=True)
    record = _grid(sheet, 20, 14, 6500.0)
    stitched.fits((130_000, 68_250))
    stitched.together(record, (130_000, 68_250))


def test_bad_path_a_layout_laid_too_wide_ends_the_job_before_anything_is_rendered(world: PipelineWorld, tmp_path: Path) -> None:
    """Scenarios: S-P20-BAD-STITCHED-TOO-WIDE"""
    ctx = series_context(world, tmp_path, ["a.tif"], {"class": "grid", "encoding": "grey"})
    sheet = write_map(tmp_path / "sheet.tif", numpy.full((48, 64, 3), 200, numpy.uint8), grey=True)
    far = numpy.array([[1.0, 0.0, 120_000.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]])
    parts = (fullres.Part(sheet, (0, 0, 64, 48), numpy.eye(3)), fullres.Part(sheet, (0, 0, 64, 48), far))
    record = fullres.Recorded(parts, (120_064, 48))
    picture = stitched.Stitched(numpy.zeros((48, 64), numpy.uint8), "grid", 2, record=record)

    with pytest.raises(StepFailedError) as raised:
        stitched.wait_stitched(ctx, picture, "layout-check", "check the layout")
    assert raised.value.code == Errors.STITCHED_TOO_LARGE
    assert raised.value.params["width"] == "120064"
    assert not ctx.local(stitched.STITCHED).exists()
    assert "help" not in world.version()
