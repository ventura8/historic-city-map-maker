import type { Page } from '@playwright/test';

import { FUNCTIONS_TIMEOUT_MS } from '../../support/emulators.js';
import { ADMIN_LOCK, adminPath, expect, test } from '../../support/test.js';
import { FRESH_HARVEST, FREE_1968, imageryText, readyImagery, sceneList } from './world.js';

// One admin test at a time: the Imagery area reads setup/status.
test.describe.configure({ lock: ADMIN_LOCK });

/**
 * A running search says how long it usually takes and, past its first minute, how long it has taken (behaviour A11, lesson
 * 728): the search's answer is held, and the page's clock moved on.
 */
test.use({ persona: 'owner', mapOwner: 'owner' });

/** Holds `imagery.search` until `release`, then lets it go on to the server, whose own answer the page gets. */
async function holdSearch(page: Page): Promise<() => void> {
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => {
        release = resolve;
    });
    await page.route('**/us-central1/imagery-search', async (route) => {
        if (route.request().method() !== 'POST') {
            await route.fallback();
            return;
        }
        await released;
        await route.fallback();
    });
    return release;
}

test(
    'Under a minute a search says only its usual length, then the minutes so far beside it',
    { tag: ['@S-A11-HAPPY-SEARCH-ELAPSED', '@S-A11-BAD-SEARCH-ELAPSED'] },
    async ({ page, lang, adminWorld, mockApiRequest, upstream }) => {
        const fixtures = { emulators: adminWorld.emulators, api: mockApiRequest, upstream };
        const imagery = await readyImagery(fixtures, adminWorld.accounts.owner.uid);
        await imagery.seedScene(FREE_1968, FRESH_HARVEST);
        await page.clock.install();
        await page.clock.resume();
        const release = await holdSearch(page);
        await page.goto(adminPath(lang, 'imagery'));
        await expect(sceneList(page, lang).getByRole('link')).toHaveCount(1);
        await page.getByRole('button', { name: imageryText(lang, 'adminContent.imagery.search') }).click();
        const searching = imageryText(lang, 'adminContent.imagery.searching');
        const line = page.getByRole('status').filter({ hasText: searching });
        const estimate = imageryText(lang, 'adminContent.imagery.searchEstimate', { total: '7' });
        await expect(line).toContainText(estimate);

        // Half a minute: still only the usual length.
        await page.clock.runFor(30_000);
        await expect(line).toHaveText(`${searching} ${estimate}`);

        // Past three minutes in all: said again at the next 15 seconds, the minutes beside the usual length.
        await page.clock.runFor(165_000);
        await expect(line).toContainText(imageryText(lang, 'adminContent.imagery.searchElapsed', { minutes: '3', total: '7' }));
        await expect(line).not.toContainText(estimate);

        // The server's own harvest: the eight frames of the fake catalogue, one of them in the list already.
        release();
        await expect(page.getByText(imageryText(lang, 'adminContent.imagery.searched', { found: '8', added: '7' })).first()).toBeVisible({
            timeout: FUNCTIONS_TIMEOUT_MS,
        });
    },
);
