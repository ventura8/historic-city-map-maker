"""scripts/ci/e2e_timings.py: e2e/timings.json from Playwright JUnit reports, the weights of a split run."""

import json
from pathlib import Path

import e2e_timings
import pytest

SEP = e2e_timings.SEP

REPORT = """<testsuites>
<testsuite name="../specs/viewer/boot.spec.ts" hostname="fn-l1440-ro">
<testcase name="boots" classname="../specs/viewer/boot.spec.ts" time="2.345"></testcase>
<testcase name="opened &#8250; a dialog" classname="../specs/viewer/boot.spec.ts" time="10"></testcase>
</testsuite>
<testsuite name="../admin/specs/journey.spec.ts" hostname="admin-c360-ro">
<testcase name="the journey" classname="../admin/specs/journey.spec.ts" time="80.04"></testcase>
</testsuite>
</testsuites>
"""


def report(tmp_path: Path, name: str, text: str) -> str:
    path = tmp_path / name
    path.write_text(text, encoding="utf-8")
    return str(path)


def test_happy_path_every_test_is_keyed_by_project_file_and_titles(tmp_path: Path) -> None:
    assert e2e_timings.timings_of(report(tmp_path, "e2e.xml", REPORT)) == {
        f"fn-l1440-ro{SEP}boot.spec.ts{SEP}boots": 2.3,
        f"fn-l1440-ro{SEP}boot.spec.ts{SEP}opened{SEP}a dialog": 10.0,
        f"admin-c360-ro{SEP}journey.spec.ts{SEP}the journey": 80.0,
    }


def test_happy_path_reports_merge_and_a_later_one_wins(tmp_path: Path) -> None:
    later = REPORT.replace('time="80.04"', 'time="60"')
    target = tmp_path / "timings.json"

    count = e2e_timings.write_timings([report(tmp_path, "a.xml", REPORT), report(tmp_path, "b.xml", later)], str(target))

    document = json.loads(target.read_text(encoding="utf-8"))
    assert count == 3
    assert document["source"] == ["a.xml", "b.xml"]
    assert document["tests"][f"admin-c360-ro{SEP}journey.spec.ts{SEP}the journey"] == 60.0
    assert list(document["tests"]) == sorted(document["tests"])


def test_happy_path_main_writes_the_timings(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    target = tmp_path / "timings.json"
    monkeypatch.setattr(e2e_timings, "TIMINGS", str(target))
    monkeypatch.setattr(e2e_timings.write_timings, "__defaults__", (str(target),))

    assert e2e_timings.main([report(tmp_path, "e2e.xml", REPORT)]) == 0
    assert len(json.loads(target.read_text(encoding="utf-8"))["tests"]) == 3


def test_bad_path_without_a_report_main_names_what_to_pass() -> None:
    assert e2e_timings.main([]) == 2
