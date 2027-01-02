import type { Locator, Page } from '@playwright/test';

import { FUNCTIONS_TIMEOUT_MS } from '../../support/emulators.js';
import type { ImageryWorld } from '../../support/imagery.js';
import { ADMIN_LOCK, adminPath, expect, test } from '../../support/test.js';
import { FRESH_HARVEST, imageryText, listedScenes, readyImagery, sceneList } from './world.js';

// One admin test at a time: the Imagery area reads setup/status and the city's scenes.
test.describe.configure({ lock: ADMIN_LOCK });

/**
 * Find past its first hundred (behaviour A130, lesson 728): scenes are read best score first, so Landsat scenes ranked below a
 * hundred declassified frames were never listed. An imported scene says its version's state and is run again from its card,
 * unless that version is still at work.
 */
test.use({ persona: 'owner', mapOwner: 'owner' });

const AT = new Date('2026-11-14T20:00:00.000Z');
const FRAMES_ABOVE = 120;
const LANDSAT = [
    { id: 'LT51820292008228MTI00', date: '2008-08-15' },
    // The one imported again: USGS's stand-in knows it (`usgs.landsatScenes`).
    { id: 'LT51830291990180MTI00', date: '1990-06-29' },
    { id: 'LT51820291984242XXX01', date: '1984-08-29' },
] as const;
const [NEWEST, MIDDLE, OLDEST] = LANDSAT;

const FOOTPRINT = [
    { lat: 44.3, lng: 25.9 },
    { lat: 44.6, lng: 25.9 },
    { lat: 44.6, lng: 26.3 },
    { lat: 44.3, lng: 26.3 },
];

/** A harvested scene over the whole city; harvested in the far future, so the page does not search by itself. */
async function seedScene(imagery: ImageryWorld, entityId: string, fields: Readonly<Record<string, unknown>>): Promise<void> {
    await imagery.cityWorld.emulators.setDocument(`cities/${imagery.city}/usgsScenes/${entityId}`, {
        ...{ entityId, downloadAvailable: true, footprint: FOOTPRINT, coverage: 1, browse: { state: 'failed' } },
        ...{ harvestedAt: FRESH_HARVEST, updatedBy: 'system:imagery', updatedAt: AT },
        ...fields,
    });
}

/** 120 free Corona frames ranked 90, then the three imported Landsat 5 scenes ranked 68. */
async function seedCrowd(imagery: ImageryWorld): Promise<void> {
    const corona = { dataset: 'corona2', sensor: 'KH-4B', acquisitionDate: '1968-09-10', status: 'candidate', resolutionM: 1.8 };
    const frames = Array.from({ length: FRAMES_ABOVE }, (_, index) => `DS1105-${String(index).padStart(4, '0')}`);
    await Promise.all(
        frames.map((id) => seedScene(imagery, id, { ...corona, rank: { score: 90, reasons: [{ code: 'free' }], version: 5 } })),
    );
    for (const { id, date } of LANDSAT) {
        await seedScene(imagery, id, {
            ...{ dataset: 'landsat_tm_c2_l1', sensor: 'L5-TM', acquisitionDate: date, status: 'imported', resolutionM: 30 },
            ...{ layerId: `landsat-${date.slice(0, 4)}`, rank: { score: 68, reasons: [{ code: 'free' }], version: 5 } },
        });
    }
}

/** The version a Landsat scene's import left, in `state`. */
async function seedVersion(imagery: ImageryWorld, scene: (typeof LANDSAT)[number], state: string): Promise<void> {
    const year = Number(scene.date.slice(0, 4));
    const source = { entityId: scene.id, dataset: 'landsat_tm_c2_l1', sensor: 'L5-TM' };
    await imagery.seedVersion(
        `v-${String(year)}`,
        {
            ...{ layerId: `landsat-${String(year)}`, origin: 'usgs', state, year, date: scene.date, sensor: 'L5-TM' },
            ...{ label: { ro: `Landsat 5, ${String(year)}` }, source: { kind: 'usgs', ...source, acquisitionDate: scene.date } },
            ...(state === 'failed' ? { error: { code: 'apiError.internal' } } : {}),
        },
        AT,
    );
}

function card(page: Page, lang: 'ro' | 'en', entityId: string): Locator {
    return sceneList(page, lang).locator(`li[data-scene="${entityId}"]`);
}

async function openFind(page: Page, lang: 'ro' | 'en'): Promise<void> {
    await page.goto(adminPath(lang, 'imagery'));
    await expect(sceneList(page, lang).getByRole('link').first()).toBeVisible({ timeout: FUNCTIONS_TIMEOUT_MS });
}

async function onlyLandsat(page: Page, lang: 'ro' | 'en'): Promise<void> {
    await page.getByRole('button', { name: imageryText(lang, 'adminContent.imagery.filter.landsat'), exact: true }).click();
}

test(
    "The Landsat filter reaches the imported scenes ranked below the first hundred; one says its version's state and runs again",
    { tag: '@S-A130-HAPPY-FIND-IMPORTED' },
    async ({ page, lang, adminWorld, mockApiRequest, upstream }) => {
        const fixtures = { emulators: adminWorld.emulators, api: mockApiRequest, upstream };
        const imagery = await readyImagery(fixtures, adminWorld.accounts.owner.uid);
        await seedCrowd(imagery);
        await upstream.scenario('usgs.landsatScenes', 'server');
        await seedVersion(imagery, MIDDLE, 'failed');
        await openFind(page, lang);

        await onlyLandsat(page, lang);

        await expect.poll(() => listedScenes(page, lang), { timeout: FUNCTIONS_TIMEOUT_MS }).toEqual([NEWEST.id, MIDDLE.id, OLDEST.id]);
        const state = imageryText(lang, 'adminContent.imagery.version.failed');
        await expect(card(page, lang, MIDDLE.id).locator('[data-imported="failed"]')).toHaveText(
            imageryText(lang, 'adminContent.imagery.tag.importedState', { state }),
        );
        await expect(card(page, lang, NEWEST.id).locator('[data-imported]')).toHaveText(
            imageryText(lang, 'adminContent.imagery.tag.imported'),
        );

        await card(page, lang, MIDDLE.id).locator('[data-run-again]').click();

        await expect(page).toHaveURL(/#\/imagery\/version\//, { timeout: FUNCTIONS_TIMEOUT_MS });
        const versionId = page.url().slice(page.url().lastIndexOf('/') + 1);
        expect(versionId).not.toBe('v-1990');
        expect(await imagery.version(versionId)).toMatchObject({ layerId: 'landsat-1990', source: { entityId: MIDDLE.id } });
    },
);

test(
    'An imported scene whose version is still at work offers no run again',
    { tag: '@S-A130-BAD-FIND-IMPORTED' },
    async ({ page, lang, adminWorld, mockApiRequest, upstream }) => {
        const fixtures = { emulators: adminWorld.emulators, api: mockApiRequest, upstream };
        const imagery = await readyImagery(fixtures, adminWorld.accounts.owner.uid);
        await seedCrowd(imagery);
        await seedVersion(imagery, MIDDLE, 'processing');
        await openFind(page, lang);
        await onlyLandsat(page, lang);
        await expect(card(page, lang, MIDDLE.id).locator('[data-imported="processing"]')).toBeVisible({ timeout: FUNCTIONS_TIMEOUT_MS });
        await expect(card(page, lang, MIDDLE.id).locator('[data-run-again]')).toHaveCount(0);
        // The same card offers it where nothing is at work.
        await expect(card(page, lang, OLDEST.id).locator('[data-run-again]')).toBeVisible();
    },
);
