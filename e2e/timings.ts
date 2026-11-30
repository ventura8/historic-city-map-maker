import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

/**
 * The measured duration of every e2e test (`e2e/timings.json`, written by `scripts/ci/e2e_timings.py` from the last full
 * run's JUnit reports), so a split run gives each machine an equal share of the time, not of the test count
 * (e2e/split.ts, docs/CI_PIPELINE.md → *Splitting a run across machines*). A missing or unreadable file gives no
 * durations: the split falls back to counts.
 */
const TIMINGS_FILE = new URL('./timings.json', import.meta.url);

/** One test's key: its project, its file's name and its titles below the file, as the JUnit report names them. */
export function timingKey(project: string, file: string, titles: readonly string[]): string {
    return `${project} › ${basename(file)} › ${titles.join(' › ')}`;
}

/** The durations in seconds by key; empty when the file is missing or not the expected shape. */
export function loadTimings(file: URL = TIMINGS_FILE): ReadonlyMap<string, number> {
    try {
        const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
        const tests = (parsed as { tests?: unknown }).tests;
        if (typeof tests !== 'object' || tests === null) {
            return new Map();
        }
        return new Map(Object.entries(tests).filter((entry): entry is [string, number] => typeof entry[1] === 'number'));
    } catch {
        return new Map();
    }
}
