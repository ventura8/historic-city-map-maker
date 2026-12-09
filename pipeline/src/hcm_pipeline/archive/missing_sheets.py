"""Inventory gaps inside the numbered extent of cadastral folders and their lettered sheets."""

from collections import defaultdict
from collections.abc import Iterable
from pathlib import PurePosixPath

from hcm_pipeline.archive import grammar


def _series(number: int) -> str:
    mark = "'" if number < 0 else ""
    return f"Seria {abs(number)}{mark}"


def _column(number: int) -> str:
    return grammar.GRID_LETTERS[number] + "1" if number >= 0 else grammar.GRID_LETTERS[-number - 1]


def _gaps(numbers: set[int]) -> list[int]:
    return sorted(set(range(min(numbers), max(numbers) + 1)) - numbers) if numbers else []


def _cell(name: str) -> tuple[int, int | None] | None:
    path = PurePosixPath(name)
    folder = path.parent.name
    row = grammar.folder_row(folder)
    if row is None:
        return None
    sheet = grammar.parse_folder_row(folder, path.stem)
    return row, None if sheet is None else sheet.col


def _missing_columns(row: int, columns: set[int | None]) -> list[str]:
    # A landmark-named sheet may be the one that belongs in a gap.
    known = {col for col in columns if col is not None}
    return [] if None in columns else [f"{_series(row)}/{_column(col)}" for col in _gaps(known)]


def _numbered_rows(names: Iterable[str]) -> list[str]:
    """An explicitly numbered row/column series also names an absent row without guessing its outer extent."""
    rows: set[int] = set()
    for name in names:
        cell = grammar.parse_row_col(PurePosixPath(name).stem)
        if cell is None:
            return []
        rows.add(cell.row)
    return [f"r{row}" for row in _gaps(rows)]


def _cadastral_rows(paths: Iterable[str]) -> dict[int, set[int | None]]:
    rows: dict[int, set[int | None]] = defaultdict(set)
    for name in paths:
        cell = _cell(name)
        if cell is not None:
            rows[cell[0]].add(cell[1])
    return rows


def missing_sheets(names: Iterable[str]) -> list[str]:
    """Only infer internal gaps. A landmark-only filename still proves its row exists."""
    paths = list(names)
    rows = _cadastral_rows(paths)
    if not rows:
        return _numbered_rows(paths)
    missing = [_series(row) for row in _gaps(set(rows))]
    for row, columns in sorted(rows.items()):
        missing.extend(_missing_columns(row, columns))
    return missing
