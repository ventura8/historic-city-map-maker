"""A page's drawing read operator by operator, whatever else stands in it (docs/research/M20-import-local.md §3, *PDFs*)."""

import pytest
from hcm_pipeline.placing.pdfcontent import operators


@pytest.mark.parametrize(
    ("content", "expected"),
    [
        (b"q 1 0 0 -1.5 .5 +2. cm /Im0 Do Q", [("q", []), ("cm", [1, 0, 0, -1.5, 0.5, 2]), ("Do", ["/Im0"]), ("Q", [])]),
        (b"% a comment q\n/Im#31 Do", [("Do", ["/Im1"])]),
        (rb"(a \) q (nested Q) cm) Tj q", [("Tj", [None]), ("q", [])]),
        (b"[(q) 12 <51>] TJ <</K /V>> BDC f*", [("TJ", [None, None, 12, None, None]), ("BDC", [None, "/K", "/V", None]), ("f*", [])]),
        (b"BI /W 2 ID \x00 q Q (\xff EI Q", [("BI", []), ("ID", ["/W", 2]), ("Q", [])]),
        (b"1 2 3 4 5 6 7 8 cm", [("cm", [2, 3, 4, 5, 6, 7, 8])]),
    ],
    ids=["matrix", "comment", "string", "array", "picture", "too-many"],
)
def test_happy_path_operators_come_with_their_operands(content: bytes, expected: list[tuple[str, list[object]]]) -> None:
    """Scenarios: S-P20-HAPPY-PDF-PAGE-AS-SHOWN"""
    assert list(operators(content)) == expected


@pytest.mark.parametrize(
    ("content", "expected"),
    [
        (b"q ) ] >> } Q", [("q", []), ("Q", [None] * 4)]),
        (b"q (never closed Q", [("q", [])]),
        (b"q BI ID never closed Q", [("q", []), ("BI", []), ("ID", [])]),
        (b"5--0 cm", [("cm", [None])]),
        (b"", []),
    ],
    ids=["brackets", "string", "picture", "number", "empty"],
)
def test_bad_path_what_is_malformed_is_passed_over(content: bytes, expected: list[tuple[str, list[object]]]) -> None:
    """Scenarios: S-P20-BAD-PDF-PAGE-AS-SHOWN"""
    assert list(operators(content)) == expected
