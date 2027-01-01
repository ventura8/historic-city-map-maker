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

export const GROUND_FLOOR = 'ground-floor-plan';
export const UPPER_FLOOR = 'first-floor-plan';

/** The place with one plan per floor (V82). */
export function floorManifest(): Json {
    const manifest = planManifest();
    const layers = manifest['layers'] as Json[];
    const plan = layers.find((layer) => layer['id'] === PLAN);
    const floor = (id: string, order: number, ro: string, en: string): Json => ({
        ...plan,
        id,
        label: { ro: `Plan ${ro}`, en: `${en} plan` },
        level: { order, label: { ro, en } },
    });
    layers.push(floor(GROUND_FLOOR, 0, 'Parter', 'Ground floor'), floor(UPPER_FLOOR, 1, 'Etajul 1', 'First floor'));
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
