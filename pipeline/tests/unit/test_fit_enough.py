"""A fit's error is believed only with enough spread pairs behind it (`ENOUGH_GCPS`), and never as the fit's own RMSE (lesson 881)."""

import json
import math

import pytest
from hcm_pipeline.georef.transforms import Fit, FitRefusal, Gcp, _checks, fit, pairs_short

from tests.contracts_loader import CONTRACTS


def expect_ok(result: Fit | FitRefusal) -> Fit:
    assert isinstance(result, Fit), result
    return result


def _spread_pairs(count: int) -> list[Gcp]:
    """`count` pairs on a jittered grid over a 3 km square near Bucharest, each off by a fixed small amount the way hand-placed ones are."""
    side = math.ceil(math.sqrt(count))
    pairs = []
    for index in range(count):
        column, row = index % side, index // side
        jitter = ((index * 7919) % 13 - 6) * 1e-6
        pairs.append(
            Gcp(
                f"g{index}",
                500.0 * column + 17 * (index % 3),
                500.0 * row + 11 * (index % 5),
                44.40 + 0.003 * row + jitter,
                26.05 + 0.004 * column - jitter,
            )
        )
    return pairs


ENOUGH_ROWS = json.loads((CONTRACTS / "georef-enough.json").read_text(encoding="utf-8"))["rows"]


@pytest.mark.parametrize("row", ENOUGH_ROWS, ids=lambda row: f"{row['transform']}-{row['enabled']}")
def test_happy_path_enough_table_is_shared_with_the_admin(row: dict[str, object]) -> None:
    pairs = _spread_pairs(int(str(row["enabled"])))
    assert pairs_short(str(row["transform"]), len(pairs)) == row["short"]
    result = fit(str(row["transform"]), pairs)
    if isinstance(result, Fit):
        assert result.short == row["short"]
        assert (result.checkpoint_rmse_m is not None) == row["fitted"]


def test_bad_a_fit_through_too_few_pairs_never_reports_its_own_rmse_as_the_checkpoint() -> None:
    """Six pairs fix a second-order polynomial exactly: the fit's own error is ~0 and no pair can be left out, so no error is claimed."""
    result = expect_ok(fit("poly2", _spread_pairs(6)))

    assert result.fit_rmse_m < 1.0
    assert result.checkpoint_rmse_m is None
    assert result.checkpoint_kind is None
    assert result.short == 9


def test_bad_a_pair_whose_remainder_cannot_fit_leaves_no_certified_error() -> None:
    pairs = _spread_pairs(8)
    held_out = {gcp.id: 1.0 for gcp in pairs[:-1]}
    fitted = {gcp.id: 0.0 for gcp in pairs}

    assert _checks(pairs, fitted, held_out) == []
    assert _checks(pairs, fitted, {gcp.id: 1.0 for gcp in pairs}) == [1.0] * 8
