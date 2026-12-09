import type { Page } from '@playwright/test';

import { expectStateSound } from '../../../support/state-check.js';
import { adminVisit } from '../../../tour/states.js';
import { SCAN_SIZE } from '../../support/imagery-geometry.js';
import { FUNCTIONS_TIMEOUT_MS } from '../../support/emulators.js';
import { ADMIN_LOCK, expect, test } from '../../support/test.js';
import { georefText, openGeoreferencer, scanPointOf } from './georef.js';
import { readyImagery } from './world.js';

// One admin test at a time: the import that needs points runs in the server's world and reads setup/status.
test.describe.configure({ lock: ADMIN_LOCK });

/**
 * The georeferencer's Map area (behaviour A16, 2026-12-07): the owner drags a rectangle on the scan (or types its sides); Save sends
 * it as the version's crop ring through the fit, so the render is cut to it. A rectangle too small, or outside the scan, is refused
 * in plain words and nothing is left to save.
 */
test.use({ persona: 'owner', mapOwner: 'owner' });

const input = (page: Page, side: 'left' | 'top' | 'right' | 'bottom') => page.locator(`.area-panel input[name="${side}"]`);

test(
    'A rectangle dragged on the scan is saved as the version crop',
    { tag: '@S-A16-HAPPY-MAP-AREA' },
    async ({ page, lang, adminWorld, mockApiRequest, upstream }) => {
        test.setTimeout(240_000);
        const imagery = await readyImagery(
            { emulators: adminWorld.emulators, api: mockApiRequest, upstream },
            adminWorld.accounts.owner.uid,
        );
        await imagery.script({ attempts: [{ outcome: 'no-match' }, { outcome: 'over' }] });
        const versionId = await openGeoreferencer(page, lang);
        const save = page.getByRole('button', { name: georefText(lang, 'adminContent.georef.save') });

        await page.getByRole('button', { name: georefText(lang, 'adminContent.georef.area.tool') }).click();
        const margin = page.getByRole('combobox', { name: georefText(lang, 'adminContent.georef.area.paper') });
        await margin.selectOption('hull');
        const from = await scanPointOf(page, lang, { x: SCAN_SIZE.width * 0.1, y: SCAN_SIZE.height * 0.1 });
        const to = await scanPointOf(page, lang, { x: SCAN_SIZE.width * 0.9, y: SCAN_SIZE.height * 0.9 });
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
        await page.mouse.move(to.x, to.y, { steps: 4 });
        await page.mouse.up();

        await expect(input(page, 'left')).not.toHaveValue('0');
        expect(Number(await input(page, 'right').inputValue())).toBeLessThan(SCAN_SIZE.width);
        await expectStateSound(page, adminVisit('georef.map-area', lang));

        await save.click();
        await expect(page).toHaveURL(new RegExp(`#/imagery/version/${versionId}$`), { timeout: FUNCTIONS_TIMEOUT_MS });
        await expect
            .poll(async () => ((await imagery.version(versionId))?.['crop'] as unknown[] | undefined)?.length, {
                timeout: FUNCTIONS_TIMEOUT_MS,
            })
            .toBe(32);
        expect((await imagery.version(versionId))?.['marginMode']).toBe('hull');
    },
);

test(
    'A rectangle too small or outside the scan is refused in plain words',
    { tag: '@S-A16-BAD-MAP-AREA' },
    async ({ page, lang, adminWorld, mockApiRequest, upstream }) => {
        test.setTimeout(240_000);
        const imagery = await readyImagery(
            { emulators: adminWorld.emulators, api: mockApiRequest, upstream },
            adminWorld.accounts.owner.uid,
        );
        await imagery.script({ attempts: [{ outcome: 'no-match' }] });
        await openGeoreferencer(page, lang);
        await page.getByRole('button', { name: georefText(lang, 'adminContent.georef.area.tool') }).click();

        await input(page, 'right').fill('3');
        await input(page, 'right').dispatchEvent('change');

        await expect(page.getByRole('alert').filter({ hasText: georefText(lang, 'adminContent.georef.area.refused') })).toBeVisible();
        // A larger side typed next is kept: the refusal goes.
        await input(page, 'right').fill('900');
        await input(page, 'right').dispatchEvent('change');
        await expect(page.locator('[data-state="area-refused"]')).toHaveCount(0);
    },
);
