import type { Locale } from '@hcm/shared';
import { expect, type Page } from '@playwright/test';

import { siteManifestData, type Json } from '../fixtures/manifest.js';
import { callController, openViewer, serveManifest, viewer } from '../support/viewer.js';

export const PLACE = 'fixture-cladire';
export const PLAN = 'exhibition-plan';

export function planManifest(): Json {
    const manifest = siteManifestData();
    const layers = manifest['layers'] as Json[];
    layers.push({
        ...layers[0],
        id: PLAN,
        kind: 'map',
        label: { ro: 'Expoziție', en: 'Exhibition' },
        year: 1906,
        order: 10,
        defaultVisible: true,
        bounds: [
            [26.08, 44.42],
            [26.09, 44.43],
        ],
        placeIds: [PLACE],
    });
    return manifest;
}

export const PLACE_PLAN_STATES = {
    'place-plan': {
        title: 'The place card with its plan shown on the map and its opacity slider',
        enter: async ({ page }: { page: Page }) => {
            await callController(page, 'openPoi', PLACE);
            const card = viewer(page).locator('hcm-poi-detail');
            await card.locator('.maps button').click();
            await expect(card.getByRole('slider')).toBeVisible();
        },
    },
} as const;

export const PLACE_PLAN_JOURNEY = {
    id: 'place-plans',
    title: 'A plan opened from its place',
    boot: async ({ page, lang }: { page: Page; lang: Locale }) => {
        await serveManifest(page, planManifest());
        await openViewer(page, { lang });
    },
    states: ['place-plan'] as const,
};
