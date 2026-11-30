"""Writes e2e/timings.json, the measured duration of every e2e test, from Playwright JUnit reports.

A split run (scripts/ci/e2e-split.sh) gives each machine an equal share of the measured time, not of the test count
(e2e/split.ts, e2e/split-reporter.ts): before this file it gave the NUC 3317 tests and 8008 s while this machine ended
after 3938 s. Refresh it after a full run, from the merged reports of both Playwright stages:

    python3 scripts/ci/e2e_timings.py reports/junit/e2e.xml reports/junit/e2e-tour-matrix.xml

A test's key is its project (the JUnit suite's `hostname`), its file's name and its titles (the test case's `name`), as
e2e/timings.ts builds it. Later reports win over earlier ones for the same key.
"""

import json
import sys
from pathlib import PurePosixPath

from cilog import get_logger
from defusedxml import ElementTree

TIMINGS = "e2e/timings.json"
# Playwright's title separator (U+203A), as its JUnit reporter and e2e/timings.ts join titles.
SEP = " \u203a "
log = get_logger("e2e-timings")


def timings_of(report: str) -> dict[str, float]:
    """Every test case of one JUnit report, its key to its duration in seconds (one decimal)."""
    durations: dict[str, float] = {}
    root = ElementTree.parse(report).getroot()
    if root is None:
        return durations
    for suite in root.iter("testsuite"):
        project = suite.get("hostname", "")
        for case in suite.iter("testcase"):
            key = SEP.join((project, PurePosixPath(case.get("classname", "")).name, case.get("name", "")))
            durations[key] = round(float(case.get("time", "0")), 1)
    return durations


def write_timings(reports: list[str], target: str = TIMINGS) -> int:
    """Merges `reports` into `target`, sorted by key; returns the number of tests."""
    merged: dict[str, float] = {}
    for report in reports:
        merged.update(timings_of(report))
    # Prettier's shape (4 spaces, the short list on one line), so the format gate accepts the file as written.
    sources = json.dumps([PurePosixPath(report).name for report in reports], ensure_ascii=False)
    lines = [f"        {json.dumps(key, ensure_ascii=False)}: {value}" for key, value in sorted(merged.items())]
    body = ",\n".join(lines)
    with open(target, "w", encoding="utf-8") as handle:
        handle.write(f'{{\n    "source": {sources},\n    "tests": {{\n{body}\n    }}\n}}\n')
    return len(merged)


def main(argv: list[str]) -> int:
    if not argv:
        log.error("name at least one Playwright JUnit report, e.g. reports/junit/e2e.xml")
        return 2
    count = write_timings(argv)
    log.info("%s: the durations of %d tests from %s", TIMINGS, count, ", ".join(argv))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
