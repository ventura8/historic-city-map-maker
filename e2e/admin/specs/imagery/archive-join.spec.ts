import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import type { Locator, Page } from '@playwright/test';

import { FUNCTIONS_TIMEOUT_MS } from '../../support/emulators.js';
import type { ImageryWorld } from '../../support/imagery.js';
import { uploadObject } from '../../support/imagery-store.js';
import { jpegBytes } from '../../support/images.js';
import { ADMIN_LOCK, adminPath, expect, test } from '../../support/test.js';
import { seedLayer } from '../settings/world.js';
import { errorText, imageryText, readyImagery, versionState } from './world.js';

// One admin test at a time: the Imagery area reads setup/status and the city's versions.
test.describe.configure({ lock: ADMIN_LOCK });

/**
 * Join with… on an archive map's page (behaviour A65; docs/research/M8-join-interfaces.md §11): the year's other archive maps the
 * join can take, one version per map (the published one, else the newest), and `imagery.join` with `versionIds` in the Functions
 * emulator. What the join cannot take is not offered; a map that changed after the page read it is refused in plain words.
 */
test.use({ persona: 'owner', mapOwner: 'owner' });

const GOLDEN = resolve(import.meta.dirname, '../../../../pipeline/tests/contracts/version.awaiting-approval.json');
const AT = new Date('2026-11-14T09:00:00.000Z');
const OPEN = 'north-1';

type Fields = Readonly<Record<string, unknown>>;

interface Seeded {
    readonly id: string;
    readonly layer: string;
    readonly label: string;
    readonly more?: Fields;
    readonly at?: Date;
}

/** An archive map of 1978 with a scan, points of its own and a render, published unless `more` says otherwise. */
async function seedMap(imagery: ImageryWorld, { id, layer, label, more = {}, at = AT }: Seeded): Promise<void> {
    const golden = JSON.parse(readFileSync(GOLDEN, 'utf8')) as {
        scan: Fields;
        georef: Fields;
        output: Fields & { readonly previewPath: string };
    };
    await uploadObject(golden.output.previewPath, new Uint8Array(await jpegBytes('#777777')), 'image/jpeg');
    const fields: Fields = {
        ...{ layerId: layer, origin: 'archive', state: 'published', year: 1978, label: { ro: label, en: label } },
        ...{ scan: golden.scan, georef: { ...golden.georef, method: 'gcps' }, output: golden.output },
        source: { kind: 'archive', archiveId: 'ar-971b77774eee2871', seriesId: 's-c7549c8348b5', sheetCount: 1 },
        mapbox: { tilesetId: `hcm-e2e.hcm-bucharest-${layer}`, origin: 'mts' },
        ...more,
    };
    // `more` takes a field away by naming it undefined: the document has none.
    await imagery.seedVersion(id, Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)), at);
}

function offer(page: Page): Locator {
    return page.locator('hcm-archive-join');
}

function joinWith(page: Page, id: string): Locator {
    return offer(page).locator(`[data-join-with="${id}"]`);
}

/** The maps offered, by their versions' ids. */
async function offered(page: Page): Promise<string[]> {
    const ids = await offer(page)
        .locator('[data-join-with]')
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('data-join-with') ?? ''));
    return ids.sort((a, b) => a.localeCompare(b));
}

async function openVersion(page: Page, lang: 'ro' | 'en', id: string): Promise<void> {
    await page.goto(adminPath(lang, `imagery/version/${id}`));
    await expect(versionState(page, lang, 'adminContent.imagery.version.published')).toBeVisible({ timeout: FUNCTIONS_TIMEOUT_MS });
}

test(
    "An archive map offers its year's other maps, one version each, and a click starts the join and links it",
    { tag: '@S-A65-HAPPY-ARCHIVE-OFFER' },
    async ({ page, lang, adminWorld, mockApiRequest, upstream }) => {
        const owner = adminWorld.accounts.owner.uid;
        const imagery = await readyImagery({ emulators: adminWorld.emulators, api: mockApiRequest, upstream }, owner);
        await seedLayer(imagery.cityWorld, 'north', AT, { year: 1978, currentVersion: OPEN });
        await seedMap(imagery, { id: OPEN, layer: 'north', label: 'Plan nord' });
        await seedMap(imagery, { id: 'south-1', layer: 'south', label: 'Plan sud' });
        // A newer version of the south map waits for approval: its published one is the one offered.
        const waiting = { state: 'awaiting_approval', mapbox: undefined };
        await seedMap(imagery, { id: 'south-2', layer: 'south', label: 'Plan sud', more: waiting, at: new Date(AT.getTime() + 60_000) });
        // The west map has no published version: the newest of its two is the one offered.
        await seedMap(imagery, { id: 'west-1', layer: 'west', label: 'Plan vest', more: waiting });
        await seedMap(imagery, { id: 'west-2', layer: 'west', label: 'Plan vest', more: waiting, at: new Date(AT.getTime() + 60_000) });

        await openVersion(page, lang, OPEN);
        await expect(joinWith(page, 'south-1')).toContainText(
            imageryText(lang, 'adminContent.imagery.join.archiveWith', { map: 'Plan sud' }),
            { timeout: FUNCTIONS_TIMEOUT_MS },
        );
        expect(await offered(page)).toEqual(['south-1', 'west-2']);
        await joinWith(page, 'south-1').click();

        // The join holds the map from now on: its page leads to the join in place of the offer.
        const joined = page.getByRole('link', { name: imageryText(lang, 'adminContent.imagery.origin.join'), exact: true });
        await expect(joined).toBeVisible({ timeout: FUNCTIONS_TIMEOUT_MS });
        await expect(offer(page).locator('[data-join-with]')).toHaveCount(0);
        const href = await joined.getAttribute('href');
        const joinId = String(href).slice(String(href).lastIndexOf('/') + 1);
        expect(await imagery.version(joinId)).toMatchObject({
            origin: 'join',
            year: 1978,
            source: { kind: 'join', parts: [{ versionId: OPEN }, { versionId: 'south-1' }] },
        });
        expect(await imagery.job(joinId)).toMatchObject({ type: 'layer-join' });
    },
);

test(
    'What the join cannot take is not offered, and a map that changed meanwhile is refused in plain words',
    { tag: '@S-A65-BAD-ARCHIVE-OFFER' },
    async ({ page, lang, adminWorld, mockApiRequest, upstream, consoleErrors }) => {
        const owner = adminWorld.accounts.owner.uid;
        const imagery = await readyImagery({ emulators: adminWorld.emulators, api: mockApiRequest, upstream }, owner);
        await seedLayer(imagery.cityWorld, 'north', AT, { year: 1978, currentVersion: OPEN });
        await seedMap(imagery, { id: OPEN, layer: 'north', label: 'Plan nord' });
        await seedMap(imagery, { id: 'south-1', layer: 'south', label: 'Plan sud' });
        const golden = JSON.parse(readFileSync(GOLDEN, 'utf8')) as { georef: Fields };
        const scene = { entityId: 'DZB1214-500094L005001', dataset: 'declassii', sensor: 'KH-9-mapping', acquisitionDate: '1978-06-01' };
        const unusable: readonly Seeded[] = [
            { id: 'frame', layer: 'frame', label: 'USGS', more: { origin: 'usgs', source: { kind: 'usgs', ...scene } } },
            { id: 'no-points', layer: 'no-points', label: 'Fără puncte', more: { georef: undefined } },
            { id: 'embedded', layer: 'embedded', label: 'GeoTIFF', more: { georef: { ...golden.georef, method: 'embedded' } } },
            { id: 'held', layer: 'held', label: 'Ținut', more: { partOf: 'another-join' } },
            { id: 'next-year', layer: 'next-year', label: 'Plan 1979', more: { year: 1979 } },
            { id: 'rejected', layer: 'rejected', label: 'Respins', more: { state: 'rejected', mapbox: undefined } },
        ];
        for (const map of unusable) {
            await seedMap(imagery, map);
        }
        // One waiting for points, as the pipeline leaves it (its help is stamped, which `seedVersion`'s plain dates cannot be).
        await imagery.cityWorld.emulators.setDocument(`cities/${imagery.city}/layerVersions/waiting`, {
            ...{ layerId: 'waiting', jobId: 'waiting', origin: 'archive', state: 'needs_gcps', year: 1978, label: { ro: 'Așteaptă' } },
            source: { kind: 'archive', archiveId: 'ar-971b77774eee2871', seriesId: 's-c7549c8348b6', sheetCount: 1 },
            help: { reason: 'low-confidence', note: 'no proof', at: AT },
            ...{ createdBy: 'system:imagery', createdAt: AT, updatedBy: 'system:imagery', updatedAt: AT },
        });

        await openVersion(page, lang, OPEN);
        await expect(joinWith(page, 'south-1')).toBeVisible({ timeout: FUNCTIONS_TIMEOUT_MS });
        expect(await offered(page)).toEqual(['south-1']);

        // The south map is rejected after the page read it: the server refuses it and says which map changed.
        await imagery.cityWorld.emulators.updateFields(`cities/${imagery.city}/layerVersions/south-1`, { state: 'rejected' }, ['state']);
        await joinWith(page, 'south-1').click();
        const refusal = errorText(lang, 'apiError.imagery.joinPartGone', { frame: 'Plan sud' });
        await expect(page.locator('hcm-snackbar').filter({ hasText: refusal })).toBeVisible({ timeout: FUNCTIONS_TIMEOUT_MS });
        await expect(joinWith(page, 'south-1')).toBeEnabled();
        await expect(offer(page).locator('[data-state="archive-join-started"]')).toHaveCount(0);
        // The refusal is the callable's 400, which the browser logs.
        expect(consoleErrors.takeMatching(/status of 400 .*imagery-join/)).toHaveLength(1);
    },
);
