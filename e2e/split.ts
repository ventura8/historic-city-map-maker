/**
 * How one Playwright run takes its part of the e2e queue when the run is split between machines (scripts/ci/e2e-split.sh,
 * docs/research/DECISIONS-for-review.md §32f): pure functions, read by `e2e/playwright.config.ts`, `e2e/projects.ts` and
 * `e2e/split-reporter.ts`, unit-tested in `e2e/test/split.test.ts`.
 *
 * - `E2E_SHARD`: "index/total" is one of `total` equal slices of the queue (Playwright's `--shard`); "first-last/total" is
 *   the slices `first` to `last` together, one contiguous part, so a faster machine takes more of it.
 * - `E2E_ADMIN_PART`: "index/total" (or "first-last/total") keeps those of `total` parts of the admin tier's projects,
 *   dealt round robin. The locked admin tests run one at a time (one Firebase project per machine), so a split gives
 *   each machine its own share of that chain instead of putting all of it into the head of the queue; the count slice of
 *   `E2E_SHARD` then applies to the other tiers only.
 */

/** Slices `first` to `last` of `total` equal ones (one slice: `first === last`). */
export interface ShardRange {
    readonly first: number;
    readonly last: number;
    readonly total: number;
}

const SHARD_FORMAT = /^(\d+)(?:-(\d+))?\/(\d+)$/;

function isWithin({ first, last, total }: ShardRange): boolean {
    return first >= 1 && first <= last && last <= total;
}

/** `E2E_SHARD` as a range; throws, naming the value, when it is malformed or out of 1..total. */
export function shardRangeOf(value: string): ShardRange {
    const [, first, last, total] = SHARD_FORMAT.exec(value) ?? [];
    const range = { first: Number(first), last: Number(last ?? first), total: Number(total) };
    if (!isWithin(range)) {
        throw new Error(`E2E_SHARD must be "index/total" or "first-last/total" within 1..total, got "${value}"`);
    }
    return range;
}

/** `E2E_SHARD` from the environment: null when unset or empty (the whole queue). */
export function shardRangeFrom(value: string | undefined): ShardRange | null {
    return value === undefined || value === '' ? null : shardRangeOf(value);
}

/**
 * `E2E_ADMIN_PART` from the environment: null when unset, empty or `duration` (every admin project; with `duration` the
 * split reporter slices the admin tests by time with `E2E_SHARD`); "index/total" or
 * "first-last/total" (parts `first` to `last` of `total`); throws when malformed.
 */
export function adminPartFrom(value: string | undefined): ShardRange | null {
    if (value === undefined || value === '' || value === ADMIN_BY_DURATION) {
        return null;
    }
    try {
        return shardRangeOf(value);
    } catch {
        throw new Error(`E2E_ADMIN_PART must be "index/total" or "first-last/total" within 1..total, got "${value}"`);
    }
}

/** Whether the admin project at `position` (0-based, in the order of e2e/projects.ts) is in `parts`: dealt round robin. */
export function inPart(position: number, parts: ShardRange | null): boolean {
    const part = parts === null ? 0 : (position % parts.total) + 1;
    return parts === null || (part >= parts.first && part <= parts.last);
}

/** The queue positions [from, to) of `range` in a queue of `count` tests; both machines compute the same boundaries. */
export function sliceBounds(count: number, { first, last, total }: ShardRange): { readonly from: number; readonly to: number } {
    return { from: Math.floor((count * (first - 1)) / total), to: Math.floor((count * last) / total) };
}

/** What the split needs to know of one test of the run, in queue order. */
export interface QueuedTest {
    /** Its project is a dependency of other projects (`setup`, `admin-setup`): it always runs, Playwright decides. */
    readonly dependency: boolean;
    /** Its project's tier (e2e/projects.ts `metadata.tier`). */
    readonly tier: string;
    /** Its measured duration in seconds (`e2e/timings.json`), when the last report had it. */
    readonly seconds?: number | undefined;
}

/** The `E2E_ADMIN_PART` that hands the admin tier to the duration split too, instead of dealing its projects. */
export const ADMIN_BY_DURATION = 'duration';

/**
 * The queue positions [from, to) of `range` in a queue of tests weighing `weights` (seconds): a test belongs to the
 * slice its midpoint falls in, so the slices of every machine meet exactly and each carries its share of the time.
 */
export function weightedBounds(
    weights: readonly number[],
    { first, last, total }: ShardRange,
): { readonly from: number; readonly to: number } {
    const sum = weights.reduce((all, weight) => all + weight, 0);
    const low = (sum * (first - 1)) / total;
    const high = (sum * last) / total;
    let before = 0;
    let from = weights.length;
    let to = weights.length;
    weights.forEach((weight, index) => {
        const middle = before + weight / 2;
        before += weight;
        from = middle >= low && from === weights.length ? index : from;
        to = middle >= high && to === weights.length && last < total ? index : to;
    });
    return { from, to };
}

/** Playwright's title separator, between the project, the file and the titles of a timing's key (e2e/timings.ts). */
const KEY_SEPARATOR = ' › ';

/** The part of a key after its project: the test itself, whichever project runs it. */
function testOf(key: string): string {
    return key.slice(key.indexOf(KEY_SEPARATOR) + KEY_SEPARATOR.length);
}

/**
 * The seconds of a test by its key: as measured in its own project, else the longest the same test took in any other. The
 * nightly `repeat` tier runs the push tiers' tests at other windows, schemes and languages and is in no full run's
 * report, so its shards would otherwise weigh a 250 s import as much as a 1 s form. Undefined for a test measured nowhere.
 */
export function secondsLookup(timings: ReadonlyMap<string, number>): (key: string) => number | undefined {
    const longest = new Map<string, number>();
    for (const [key, seconds] of timings) {
        longest.set(testOf(key), Math.max(seconds, longest.get(testOf(key)) ?? 0));
    }
    return (key) => timings.get(key) ?? longest.get(testOf(key));
}

/** The median of the known durations (an unmeasured test weighs that); 1 s when none is known. */
function medianOf(seconds: readonly number[]): number {
    const sorted = [...seconds].sort((a, b) => a - b);
    return sorted.length === 0 ? 1 : (sorted[Math.floor(sorted.length / 2)] ?? 1);
}

/** The positions of `group` (queue positions) outside `range`: by measured time when any test has one, else by count. */
function outside(tests: readonly QueuedTest[], group: readonly number[], range: ShardRange): number[] {
    const known = group.flatMap((position) => {
        const seconds = tests[position]?.seconds;
        return seconds === undefined ? [] : [seconds];
    });
    const fallback = medianOf(known);
    const { from, to } =
        known.length === 0
            ? sliceBounds(group.length, range)
            : weightedBounds(
                  group.map((position) => tests[position]?.seconds ?? fallback),
                  range,
              );
    return group.filter((_, index) => index < from || index >= to);
}

/**
 * The positions of `tests` (the whole queue, in order) that this run leaves out. The dependency projects always run.
 * Of the tests outside the admin tier, those outside `range`; with `adminByDuration`, the admin tier's tests are sliced
 * the same way on their own (each machine takes its share of the admin time, its locked chain included), otherwise they
 * stay: `E2E_ADMIN_PART` already chose their projects. With measured durations (`e2e/timings.json`) the slices carry
 * equal time, not equal counts.
 */
export function excludedPositions(tests: readonly QueuedTest[], range: ShardRange, adminByDuration = false): number[] {
    const sliced = tests.flatMap((test, position) => (test.dependency || test.tier === 'admin' ? [] : [position]));
    const admin = tests.flatMap((test, position) => (!test.dependency && test.tier === 'admin' ? [position] : []));
    const out = [...outside(tests, sliced, range), ...(adminByDuration ? outside(tests, admin, range) : [])];
    return out.sort((a, b) => a - b);
}
