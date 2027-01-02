import type { Page } from '@playwright/test';

import { expect, test } from '../../support/content-test.js';
import { seedPublicCity } from '../../support/flows.js';
import { seedPhoto, servePhotoImages } from '../../support/photos.js';
import { AT } from './drawing.js';
import { poisText, seedCategories, seedPlace } from './places.js';

/**
 * A place's photos in the order the public map shows them (behaviour A198): each chosen photo moves up or down by its own
 * button, the first has no way up and the last no way down, and Save writes the new order.
 */

const PHOTOS = ['gara', 'piata', 'turnul'] as const;

function move(page: Page, lang: 'ro' | 'en', way: 'Up' | 'Down', title: string) {
    return page.getByRole('button', { name: poisText(lang, `adminContent.pois.field.movePhoto${way}`, { title }), exact: true });
}

test(
    "A place's photos move up and down, never past the first or the last",
    { tag: ['@S-A198-HAPPY-REORDER', '@S-A198-BAD-REORDER'] },
    async ({ page, lang, content }) => {
        await servePhotoImages(page);
        await seedPublicCity(content, AT);
        await seedCategories(content, AT);
        for (const id of PHOTOS) {
            await seedPhoto(content, { id, title: id }, AT);
        }
        await seedPlace(content, { id: 'nord', title: 'Gara de Nord', at: [26.07, 44.446], extra: { photoIds: [...PHOTOS] } }, AT);
        await page.goto(content.address(lang, 'pois/nord', { map: false }));
        await expect(move(page, lang, 'Down', 'gara')).toBeVisible();

        await expect(move(page, lang, 'Up', 'gara')).toBeDisabled();
        await expect(move(page, lang, 'Down', 'turnul')).toBeDisabled();
        await expect(move(page, lang, 'Up', 'piata')).toBeEnabled();

        // The last one up, then the first one down: gara, turnul, piata, then turnul, gara, piata.
        await move(page, lang, 'Up', 'turnul').click();
        await expect(move(page, lang, 'Down', 'piata')).toBeDisabled();
        await move(page, lang, 'Down', 'gara').click();
        await expect(move(page, lang, 'Up', 'turnul')).toBeDisabled();
        await page.getByRole('button', { name: poisText(lang, 'adminContent.common.save'), exact: true }).click();

        await expect.poll(async () => (await content.document('pois/nord'))?.['photoIds']).toEqual(['turnul', 'gara', 'piata']);
    },
);
