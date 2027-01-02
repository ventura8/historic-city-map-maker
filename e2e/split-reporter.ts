import process from 'node:process';

import type { FullConfig, Reporter, Suite, TestRun } from '@playwright/test/reporter';

import { ADMIN_BY_DURATION, excludedPositions, secondsLookup, shardRangeFrom } from './split.js';
import { loadTimings, timingKey } from './timings.js';

/**
 * The shard of a split run whose admin tier is divided by `E2E_ADMIN_PART` (docs/research/DECISIONS-for-review.md §32f).
 * Playwright's own shard counts every test of the queue, so each machine's admin projects would move the other tiers'
 * boundaries and sit in whichever slice holds the queue's head. `e2e/playwright.config.ts` registers this reporter only
 * when both `E2E_SHARD` and `E2E_ADMIN_PART` are set: it turns the built-in shard off and leaves out, of the tests outside
 * the admin tier and the dependency projects, those outside `E2E_SHARD` (e2e/split.ts). Both machines see the same queue
 * of those tests, so their slices meet exactly; each runs every admin test of its part. With `E2E_ADMIN_PART=duration`
 * the admin tests are sliced by `E2E_SHARD` too, on their own. The slices weigh each test by its measured duration
 * (`e2e/timings.json`), so every machine gets its share of the time, not of the count.
 */
export default class SplitReporter implements Reporter {
    preprocess({ config, suite, testRun }: { config: FullConfig; suite: Suite; testRun: TestRun }): Promise<void> {
        const range = shardRangeFrom(process.env['E2E_SHARD']);
        if (range === null) {
            return Promise.resolve();
        }
        testRun.skipSharding();
        const dependencies = new Set(config.projects.flatMap((project) => project.dependencies));
        const tests = suite.allTests();
        const secondsOf = secondsLookup(loadTimings());
        const queued = tests.map((test) => {
            const project = test.parent.project();
            const name = project?.name ?? '';
            const seconds = secondsOf(timingKey(name, test.location.file, test.titlePath().slice(3)));
            return { dependency: dependencies.has(name), tier: String(project?.metadata['tier'] ?? ''), seconds };
        });
        const adminByDuration = process.env['E2E_ADMIN_PART'] === ADMIN_BY_DURATION;
        for (const position of excludedPositions(queued, range, adminByDuration)) {
            const test = tests[position];
            if (test !== undefined) {
                testRun.exclude(test);
            }
        }
        return Promise.resolve();
    }

    printsToStdio(): boolean {
        return false;
    }
}
