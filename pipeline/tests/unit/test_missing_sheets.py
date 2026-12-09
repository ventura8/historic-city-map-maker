"""Names of absent sheets stay in the archive's coordinates when its display grid starts at zero."""

from hcm_pipeline.archive.missing_sheets import missing_sheets


def test_cadastral_inventory() -> None:
    present = (9, 11, 12, 15, 18, 19, 21)
    names = [f"Plan/Seria {row}/A.jpg" for row in present]
    assert missing_sheets([*names, "Plan/Seria 11/C.jpg"]) == [
        "Seria 10",
        "Seria 13",
        "Seria 14",
        "Seria 16",
        "Seria 17",
        "Seria 20",
        "Seria 11/B",
    ]


def test_unmarked_sheet_proves_row_and_primed_columns_keep_names() -> None:
    assert missing_sheets(["Seria 1'/A.tif", "Seria 1/A1.tif", "Seria 1/C1.tif", "Seria 0/landmark.tif"]) == ["Seria 1/B1"]
    assert missing_sheets(["atlas/1.jpg", "atlas/3.jpg"]) == []
    assert missing_sheets(["Seria 1/A.jpg", "Seria 1/C.jpg", "Seria 1/market.jpg"]) == []
    assert missing_sheets(["Seria 3'/A.jpg", "Seria 1'/A.jpg"]) == ["Seria 2'"]


def test_numbered_rows_require_explicit_coordinates() -> None:
    assert missing_sheets(["plan/r9c1.jpg", "plan/r11c2.jpg"]) == ["r10"]
    assert missing_sheets(["plan/9-01.jpg", "plan/11-02.jpg", "plan/legend.jpg"]) == []
