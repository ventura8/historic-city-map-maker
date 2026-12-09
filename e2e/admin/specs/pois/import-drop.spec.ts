import type { Page } from '@playwright/test';

import { expect, test } from '../../support/content-test.js';
import type { ContentWorld } from '../../support/content.js';
import { seedPublicCity } from '../../support/flows.js';
import { feature, poisText, seedCategories } from './places.js';

/**
 * A GeoJSON file dropped on the places list starts the same import as Import file (lesson of 12ec69f93: four of six upload
 * surfaces took no dropped file); a drop that carries no file opens nothing.
 */

const AT = new Date('2026-10-17T09:00:00.000Z');

async function openPlaces(page: Page, content: ContentWorld, lang: 'ro' | 'en'): Promise<void> {
    await seedPublicCity(content, AT);
    await seedCategories(content, AT);
    await page.goto(content.address(lang, 'pois', { map: false }));
    await expect(page.locator('hcm-poi-list .list-head')).toBeVisible();
}

/** Drags `file` (or only text when null) over the places list's head and drops it there. */
async function dropOnList(page: Page, file: { readonly name: string; readonly text: string } | null): Promise<void> {
    const transfer = await page.evaluateHandle((dropped) => {
        const data = new DataTransfer();
        if (dropped === null) {
            data.setData('text/plain', 'not a file');
        } else {
            data.items.add(new File([dropped.text], dropped.name, { type: 'application/geo+json' }));
        }
        return data;
    }, file);
    const head = page.locator('hcm-poi-list .list-head');
    await head.dispatchEvent('dragover', { dataTransfer: transfer });
    await head.dispatchEvent('drop', { dataTransfer: transfer });
}

test(
    'A GeoJSON file dropped on the places list is previewed for import',
    { tag: '@S-A34-HAPPY-DROP-FILE' },
    async ({ page, lang, content }) => {
        await openPlaces(page, content, lang);
        const text = JSON.stringify({
            type: 'FeatureCollection',
            features: [feature({ type: 'Point', coordinates: [26.0972, 44.4412] }, { title: { ro: 'Ateneul' }, category: 'monuments' })],
        });

        await dropOnList(page, { name: 'ateneu.geojson', text });

        const dialog = page.locator('hcm-dialog.import-dialog');
        await expect(dialog.getByText(poisText(lang, 'adminContent.pois.import.created', { count: '1' }))).toBeVisible();
    },
);

test('A drop that carries no file opens no import', { tag: '@S-A34-BAD-DROP-NO-FILE' }, async ({ page, lang, content }) => {
    await openPlaces(page, content, lang);

    await dropOnList(page, null);

    await expect(page.locator('hcm-dialog.import-dialog[open]')).toHaveCount(0);
    await expect(page.locator('hcm-poi-list .list-head[data-over]')).toHaveCount(0);
});
