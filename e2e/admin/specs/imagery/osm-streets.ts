import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';

import { renderedFeatureIds } from '../../../support/map.js';
import { expectStateSound } from '../../../support/state-check.js';
import { adminVisit } from '../../../tour/states.js';
import { expect } from '../../support/test.js';
import { georefText } from './georef.js';

/** A repeating synthetic vector tile containing streets, rivers, churches and a shop. */
export async function expectOsmOverlay(page: Page, lang: 'ro' | 'en'): Promise<void> {
    const tile = await readFile(new URL('../../../fixtures/osm-landmarks.mvt', import.meta.url));
    await page.route('**/v4/mapbox.mapbox-streets-v8.json*', (route) =>
        route.fulfill({
            json: {
                tilejson: '2.2.0',
                tiles: ['https://api.mapbox.com/v4/georef-fixture/{z}/{x}/{y}.vector.pbf'],
                vector_layers: ['road', 'waterway', 'poi_label'].map((id) => ({ id, fields: {} })),
            },
        }),
    );
    await page.route('**/v4/georef-fixture/**', (route) => route.fulfill({ body: tile, contentType: 'application/x-protobuf' }));
    const toggle = page.getByRole('checkbox', { name: georefText(lang, 'adminContent.georef.osmStreets') });
    await expect(toggle).not.toBeChecked();
    await toggle.check();
    await expect.poll(() => renderedFeatureIds(page, 'georef-osm-')).toEqual(['church', 'river', 'street']);
    await expectStateSound(page, adminVisit('georef.osm-streets', lang));
    await toggle.uncheck();
    await expect.poll(() => renderedFeatureIds(page, 'georef-osm-')).toEqual([]);
}
