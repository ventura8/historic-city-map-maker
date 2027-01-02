import type { Locator, Page } from '@playwright/test';

import { expectStateSound } from '../../../support/state-check.js';
import { adminVisit } from '../../../tour/states.js';
import { expect, test } from '../../support/content-test.js';
import type { ContentWorld } from '../../support/content.js';
import { seedPublicCity } from '../../support/flows.js';
import { poisText, seedCategories, seedPlace } from './places.js';

/**
 * A place saved with the name of another place within 50 m (behaviour A242): Save opens the duplicate dialog instead of saving.
 * Merge into it keeps the other place, adds the saved place's category to it and deletes the saved one; Save anyway, for a
 * match that is not the same place, saves it as it is and leaves the other place untouched.
 */

const AT = new Date('2026-10-17T09:00:00.000Z');

/** The market hall, then a second entry for it about 10 m away, under another category. */
async function seedPair(content: ContentWorld): Promise<void> {
    await seedPublicCity(content, AT);
    await seedCategories(content, AT);
    await seedPlace(content, { id: 'hala', title: 'Hala Matache', at: [26.0905, 44.4455] }, AT);
    await seedPlace(content, { id: 'hala-2', title: 'Hala Matachi', at: [26.0906, 44.4455], extra: { category: 'markets' } }, AT);
}

function title(page: Page, lang: 'ro' | 'en'): Locator {
    return page.getByRole('textbox', { name: poisText(lang, 'adminContent.pois.field.titleRo') });
}

/** Opens the second entry, names it like the first and presses Save: the duplicate dialog opens. */
async function saveAsDuplicate(page: Page, content: ContentWorld, lang: 'ro' | 'en'): Promise<Locator> {
    await seedPair(content);
    await page.goto(content.address(lang, 'pois/hala-2', { map: false }));
    await expect(title(page, lang)).toHaveValue('Hala Matachi');
    await title(page, lang).fill('Hala Matache');
    await page.getByRole('button', { name: poisText(lang, 'adminContent.common.save'), exact: true }).click();
    const dialog = page.getByRole('dialog', { name: poisText(lang, 'adminContent.pois.duplicate.title') });
    await expect(dialog).toBeVisible();
    // The body and the buttons are slotted into hcm-dialog, so they sit under its host, not under the inner <dialog>.
    const host = page.locator('hcm-dialog.duplicate-dialog');
    await expect(host).toContainText('Hala Matache');
    return host;
}

test(
    'A place named like another within 50 m warns on Save, and Merge into it keeps one place with both categories',
    { tag: ['@S-A242-HAPPY-DUPLICATE-MERGE'] },
    async ({ page, lang, content }) => {
        test.setTimeout(120_000);
        const dialog = await saveAsDuplicate(page, content, lang);
        await expectStateSound(page, adminVisit('pois.duplicate', lang));

        await dialog.getByRole('button', { name: poisText(lang, 'adminContent.pois.duplicate.merge') }).click();
        // The snackbar's message, not its live region, which repeats the text a moment after it shows.
        await expect(page.locator('hcm-snackbar .snackbar .message')).toHaveText(poisText(lang, 'adminContent.pois.duplicate.merged'));
        await expect.poll(async () => content.document('pois/hala-2')).toBeUndefined();
        const kept = await content.document('pois/hala');
        expect(kept?.['category']).toBe('monuments');
        expect(kept?.['extraCategories']).toEqual(['markets']);
        await page.goto(content.address(lang, 'pois/hala', { map: false }));
        const extras = page.getByRole('group', { name: poisText(lang, 'adminContent.pois.field.extraCategories') });
        await expect(extras.getByRole('listitem')).toContainText({ ro: 'Piețe', en: 'Markets' }[lang]);
    },
);

test(
    'A name match that is not the same place: Save anyway saves it as it is and leaves the other place untouched',
    { tag: ['@S-A242-BAD-DUPLICATE-SAVE-ANYWAY'] },
    async ({ page, lang, content }) => {
        test.setTimeout(120_000);
        const dialog = await saveAsDuplicate(page, content, lang);

        await dialog.getByRole('button', { name: poisText(lang, 'adminContent.pois.duplicate.saveAnyway') }).click();
        await expect(page.getByText(poisText(lang, 'adminContent.pois.state.saved'), { exact: true })).toBeVisible();
        expect((await content.document('pois/hala-2'))?.['title']).toEqual({ ro: 'Hala Matache' });
        const other = await content.document('pois/hala');
        expect(other?.['title']).toEqual({ ro: 'Hala Matache' });
        expect(other).not.toHaveProperty('extraCategories');
        await expect(page.getByRole('group', { name: poisText(lang, 'adminContent.pois.field.extraCategories') })).toHaveCount(0);
    },
);

test(
    'A merge into a place deleted meanwhile is refused, says so and leaves the open place unsaved',
    { tag: ['@S-A242-BAD-DUPLICATE-MERGE-GONE'] },
    async ({ page, lang, content }) => {
        test.setTimeout(120_000);
        const dialog = await saveAsDuplicate(page, content, lang);
        // Another admin deletes the place it would merge into while the dialog is open.
        await content.emulators.deleteDocument(content.path('pois/hala'));

        await dialog.getByRole('button', { name: poisText(lang, 'adminContent.pois.duplicate.merge') }).click();
        await expect(page.getByText(poisText(lang, 'adminContent.pois.gone'))).toBeVisible();
        await expect(page.getByText(poisText(lang, 'adminContent.pois.duplicate.merged'))).toHaveCount(0);
        const open = await content.document('pois/hala-2');
        expect(open?.['title']).toEqual({ ro: 'Hala Matachi' });
        expect(open).not.toHaveProperty('extraCategories');
    },
);
