import { GEODES_KEYS } from '@hcm/test-support/fakes';
import type { Locator, Page } from '@playwright/test';

import { expectStateSound } from '../../support/state-check.js';
import { adminVisit } from '../../tour/states.js';
import { PROJECT_CITY } from '../support/content.js';
import { FUNCTIONS_TIMEOUT_MS } from '../support/emulators.js';
import { sourcesText } from '../support/i18n.js';
import { SetupPage, standInProviderPages } from '../support/setup-page.js';
import { seedClaimedCity, seedSetupStatus } from '../support/steps.js';
import { ADMIN_LOCK, adminPath, expect, test } from '../support/test.js';

// One admin test at a time (the emulators are one Firebase project): see ADMIN_LOCK.
test.describe.configure({ lock: ADMIN_LOCK });

/**
 * SPOT on the Sources card (behaviour A244, docs/research/M32-spot.md §3): off until the owner turns it on; then its account, CNES's page
 * to make the free account and the key on, and the box the key is pasted into. The key goes to Secret Manager and is never shown again; a
 * text that is not a whole key is said at the box, and a key Google could not store leaves the source without one.
 */
test.use({ persona: 'owner', mapOwner: 'owner' });

/** The Sources card with SPOT turned on. */
async function spotOn(page: Page, lang: 'ro' | 'en'): Promise<Locator> {
    await page.goto(adminPath(lang, 'setup/sources'));
    const spot = (await new SetupPage(page, lang).show('sources')).locator('[data-source="spot"]');
    const toggle = spot.getByRole('switch', { name: sourcesText(lang, 'adminSources.spot.title'), exact: true });
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await toggle.click();
    return spot;
}

test.beforeEach(async ({ page, adminWorld, upstream }) => {
    await seedClaimedCity(adminWorld.emulators, adminWorld.accounts.owner.uid, true);
    await seedSetupStatus(adminWorld.emulators, adminWorld.accounts.owner.uid, {});
    await upstream.scenario('google.provisioned', 'server');
    await standInProviderPages(page.context(), ['https://geodes-portal.cnes.fr']);
});

test(
    "The owner turns SPOT on, follows the link to CNES and saves the key, which only Google's Secret Manager keeps",
    { tag: '@S-A244-HAPPY-KEY' },
    async ({ page, lang, adminWorld }) => {
        const spot = await spotOn(page, lang);
        await expect(spot.locator('[data-account="needed"]')).toBeVisible();
        await expect(spot.getByRole('link', { name: sourcesText(lang, 'adminSources.account.geodes.signUp') })).toHaveAttribute(
            'href',
            'https://geodes-portal.cnes.fr/',
        );
        await expectStateSound(page, adminVisit('setup-sources-spot', lang));

        const box = spot.getByLabel(sourcesText(lang, 'adminSources.spot.key.label'));
        await box.fill(GEODES_KEYS.approved);
        await box.press('Enter');

        await expect(spot.locator('[data-account="signedIn"]')).toBeVisible({ timeout: FUNCTIONS_TIMEOUT_MS });
        await expect(box).toHaveValue('');
        const status = await adminWorld.emulators.document('setup/status');
        expect(status?.['geodes']).toEqual({ savedAt: expect.anything() });
        expect(JSON.stringify(status)).not.toContain(GEODES_KEYS.approved);
    },
);

test(
    'A text that is not a whole key, and a key Google could not store, are said at the box',
    { tag: '@S-A244-BAD-KEY-SAVE' },
    async ({ page, lang, adminWorld, upstream, consoleErrors }) => {
        const spot = await spotOn(page, lang);
        const box = spot.getByLabel(sourcesText(lang, 'adminSources.spot.key.label'));
        await box.fill('abc');
        await box.press('Enter');
        await expect(spot.getByRole('alert')).toHaveText(sourcesText(lang, 'adminSources.spot.key.short'));

        await upstream.fail('secret-manager', 'forbidden', 'server');
        await box.fill(GEODES_KEYS.approved);
        await box.press('Enter');

        await expect(spot.getByRole('alert')).toContainText(sourcesText(lang, 'adminSources.spot.key.prepare'), {
            timeout: FUNCTIONS_TIMEOUT_MS,
        });
        await expect(spot.locator('[data-account="needed"]')).toBeVisible();
        expect((await adminWorld.emulators.document(`cities/${PROJECT_CITY}`)) ?? {}).not.toHaveProperty('geodes');
        expect(await adminWorld.emulators.document('setup/status')).not.toHaveProperty('geodes');
        consoleErrors.takeMatching(/status of [45]\d\d/);
    },
);
