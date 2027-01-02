import type { Page } from '@playwright/test';

import { PROJECT_CITY, projectCity } from '../../support/content.js';
import { FUNCTIONS_TIMEOUT_MS, type EmulatorWorld } from '../../support/emulators.js';
import { jpegBytes, photoFile } from '../../support/images.js';
import { awaitProcessed, photoInput, rememberPhotoChoices, seedPhotosCity, servePhotoImages } from '../../support/photos.js';
import { ADMIN_LOCK, adminPath, expect, test } from '../../support/test.js';
import { E2E_PROJECT_ID, emulatorOrigin } from '../../world.js';
import { AT, cityText, shellText } from '../cities/world.js';

// One admin test at a time: memberships (`admins/*`) are the project's.
test.describe.configure({ lock: ADMIN_LOCK });

/**
 * An uploader and where pictures come from (behaviour A182, docs/research/M28-sources.md §7): satellite search stays with the
 * owner and the editors, and the Contribute page says why; a photo found in an allowed source is sent with its author, licence
 * and address, and waits in Review until someone who may approve it does.
 */
test.use({ persona: 'admin', mapOwner: 'owner', admins: ['admin'] });

async function setRole(emulators: EmulatorWorld, uid: string, role: string): Promise<void> {
    await emulators.updateFields(`admins/${uid}`, { cities: { [PROJECT_CITY]: role } }, ['cities']);
}

async function openContribute(page: Page, lang: 'ro' | 'en'): Promise<void> {
    await page.goto(adminPath(lang, `contribute/${PROJECT_CITY}`));
    await expect(page.locator('[data-satellite-note]')).toBeVisible();
}

test(
    'The Contribute page says why satellite search is missing; its address and the search itself are refused',
    { tag: '@S-A182-BAD-UPLOADER-SATELLITE' },
    async ({ page, lang, adminWorld, mockApiRequest }) => {
        const { emulators, accounts } = adminWorld;
        await seedPhotosCity(projectCity(emulators, accounts.owner.uid), AT);
        await setRole(emulators, accounts.admin.uid, 'uploader');

        await openContribute(page, lang);
        const note = page.locator('[data-satellite-note]');
        await expect(note).toContainText(cityText(lang, 'adminContent.contribute.satelliteNote'));
        await expect(note).toContainText(cityText(lang, 'adminContent.contribute.satelliteNote2'));

        // The Imagery address leads back to the uploader's photos, and the navigation does not offer it.
        await page.goto(adminPath(lang, 'imagery'));
        await expect(page).toHaveURL(/#\/photos$/);
        await expect(page.getByRole('link', { name: shellText(lang, 'adminShell.nav.imagery'), exact: true })).toHaveCount(0);

        // Asked past the page, the callable refuses the role too.
        const { idToken } = await emulators.signIn('admin');
        const answer = await mockApiRequest.post(`${emulatorOrigin('functions')}/${E2E_PROJECT_ID}/us-central1/imagery-search`, {
            headers: { authorization: `Bearer ${idToken}` },
            data: { data: { cityId: PROJECT_CITY } },
        });
        expect(answer.status()).toBe(403);
    },
);

test(
    'A photo sent with its author, licence and source address waits in Review until a reviewer approves it',
    { tag: '@S-A182-HAPPY-UPLOADER-PHOTOS' },
    async ({ page, lang, adminWorld }, testInfo) => {
        test.setTimeout(180_000);
        const { emulators, accounts } = adminWorld;
        await seedPhotosCity(projectCity(emulators, accounts.owner.uid), AT);
        await setRole(emulators, accounts.admin.uid, 'uploader');
        await servePhotoImages(page);
        const source = { author: 'Arhiva E2E', sourceLabel: 'Colecția E2E', sourceUrl: 'https://arhiva.example/e2e' };
        await rememberPhotoChoices(page, { sticky: { ...source, license: 'CC-BY-4.0' }, lastPin: [26.1025, 44.4355] });

        await openContribute(page, lang);
        await page.getByRole('link', { name: cityText(lang, 'adminContent.contribute.openAdmin') }).click();
        await expect(page).toHaveURL(/#\/photos$/);
        await photoInput(page).setInputFiles(await photoFile(testInfo, 'Strada_Lipscani.jpg', await jpegBytes('#777777')));

        const city = projectCity(emulators, accounts.admin.uid);
        await awaitProcessed(city, 1);
        const photos = async () => Object.values(await emulators.collection(`cities/${PROJECT_CITY}/photos`));
        expect(await photos()).toEqual([
            expect.objectContaining({ ...source, license: 'CC-BY-4.0', published: false, reviewStatus: 'pending' }),
        ]);
        await expect(page.getByText(cityText(lang, 'adminContent.review.status.pending')).first()).toBeVisible();

        // The same account as a moderator (the owner raised the role): the photo is in the queue, and Approve publishes it.
        await setRole(emulators, accounts.admin.uid, 'moderator');
        await page.reload();
        await expect(async () => {
            // Until the page has read the new role it leads the address back to the photos.
            await page.goto(adminPath(lang, 'review'));
            await expect(page.locator('li.card').first()).toBeVisible({ timeout: 5_000 });
        }).toPass({ timeout: FUNCTIONS_TIMEOUT_MS });
        const card = page.locator('li.card').filter({ hasText: 'Strada Lipscani' });
        await card.getByRole('button', { name: cityText(lang, 'adminContent.review.approve'), exact: true }).click();
        await expect
            .poll(async () => (await photos())[0], { timeout: FUNCTIONS_TIMEOUT_MS })
            .toMatchObject({ reviewStatus: 'approved', published: true });
    },
);
