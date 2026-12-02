import type { Page, Request } from '@playwright/test';

import { writesShared } from '../../support/shared-writers.js';
import { expect } from '../../support/test.js';

/** How long a test may wait at its end for those calls: the harvest's own limit in the admin (`search.ts`) and more. */
const SETTLE_TIMEOUT_MS = 120_000;

/** Each page's follower, so a test that navigates its page mid-call can wait for them first (`settledOn`). */
const FOLLOWERS = new WeakMap<Page, SceneWriters>();

/**
 * Follows one page's callables that write shared state (`writesShared`), so its test ends only once each has answered (`settled`). A navigation that
 * cuts one off leaves it open here: a test that leaves or reloads its page waits for them first (`docs/LESSONS.md` 404).
 */
export class SceneWriters {
    readonly #open = new Set<Request>();

    /** Resolves once the page's shared-state callables answered; a page without a follower has none to wait for. */
    static async settledOn(page: Page): Promise<void> {
        await FOLLOWERS.get(page)?.settled();
    }

    constructor(page: Page) {
        FOLLOWERS.set(page, this);
        page.on('request', (request) => {
            if (writesShared(request.url(), request.method())) {
                this.#open.add(request);
            }
        });
        const settle = (request: Request): void => {
            this.#open.delete(request);
        };
        page.on('requestfinished', settle);
        page.on('requestfailed', settle);
    }

    /** Resolves once none of the page's shared-state callables is under way (the server answered each one). */
    async settled(): Promise<void> {
        await expect
            .poll(() => [...this.#open].map((request) => `${request.url()} ${request.postData() ?? ''}`), {
                message: 'the callables of the page that write shared state answered (those still open are listed)',
                timeout: SETTLE_TIMEOUT_MS,
            })
            .toEqual([]);
    }
}
