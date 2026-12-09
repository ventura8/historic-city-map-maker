import { translateAdminContent, translateApiError } from '@hcm/shared';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';

import { expectStateSound } from '../../../support/state-check.js';
import { adminVisit } from '../../../tour/states.js';
import type { ContentWorld } from '../../support/content.js';
import { expect, test } from '../../support/content-test.js';
import { FUNCTIONS_TIMEOUT_MS } from '../../support/emulators.js';
import { uploadObject } from '../../support/imagery-store.js';
import { seedCity, seedJob } from '../../support/ops.js';

/**
 * Per-sheet georeferencing (docs/research/M20-import-local.md §24): a series parked for points (the 1969 atlas) is fitted sheet by sheet.
 * The version page's Fit sheet by sheet opens its first sheet; with none listed the georeferencer offers List the sheets, which
 * `imagery.applySheets` answers from the series' parts record in the Functions emulator; a sheet shows its place, its error, Previous,
 * Next and Exclude sheet (`imagery.excludeSheet`). A frame that is not a series is refused in plain words.
 */

const SERIES = 'ar-mwqyrtp8-bucuresti-harta-1969';
const LAYER = 'bucuresti-harta-1969';
const AT = new Date('2026-12-02T08:00:00Z');
const GOLDEN = resolve(import.meta.dirname, '../../../../pipeline/tests/contracts/version.awaiting-approval.json');
const IDENTITY = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
];

type Lang = 'ro' | 'en';

function text(lang: Lang, key: Parameters<typeof translateAdminContent>[1], values: Record<string, string> = {}): string {
    return translateAdminContent(lang, key, values);
}

/** The atlas parked for points as the worker leaves it, with its parts record; `origin` usgs for a frame. */
async function seedAtlas(world: ContentWorld, origin: 'archive' | 'usgs', files = 2): Promise<string> {
    const folder = `rasters/${world.city}/${LAYER}/${SERIES}`;
    const golden = JSON.parse(
        readFileSync(GOLDEN, 'utf8').replaceAll('rasters/bucharest/kh-4a-corona-1966/job-1966-0712', folder),
    ) as Record<string, unknown>;
    const parts = {
        size: [400, 300],
        parts: [0, 1].map((n) => ({
            path: `/w/pag-00${String(n + 1)}.tif`,
            box: [0, 0, 200, 300],
            matrix: IDENTITY.map((row, i) => (i === 0 ? [1, 0, n * 200] : row)),
        })),
    };
    // The version page's picture and the georeferencer's scan, so neither page asks for a file that is not there.
    const grey = sharp({ create: { width: 64, height: 48, channels: 3, background: { r: 180, g: 180, b: 170 } } });
    await uploadObject(`${folder}/preview.png`, new Uint8Array(await grey.clone().png().toBuffer()), 'image/png');
    await uploadObject(`${folder}/scan-preview.jpg`, new Uint8Array(await grey.clone().jpeg().toBuffer()), 'image/jpeg');
    const layout = {
        revision: 1,
        rows: 1,
        cols: 2,
        width: 400,
        height: 300,
        seams: [],
        quality: { placedPct: 100, seamMedian: 1, seamRmsPx: 0, verdict: 'check' },
        sheets: parts.parts.map((part, col) => ({
            name: part.path,
            row: 0,
            col,
            turn: 0,
            flip: false,
            source: 'name',
            width: 200,
            height: 300,
            matrix: [1, 0, col * 200, 0, 1, 0],
        })),
    };
    await uploadObject(`${folder}/layout.json`, new TextEncoder().encode(JSON.stringify(layout)), 'application/json');
    await seedCity(world, AT);
    await seedJob(
        world,
        SERIES,
        {
            ...{ type: 'archive-series', status: 'awaiting_gcps', layerId: LAYER, versionId: SERIES },
            params: { archiveId: 'ar-0123456789abcdef', seriesId: 's-b250f2e03a5f', class: 'atlas', sheets: 2, encoding: 'grey', order: 0 },
            ...{ runOn: 'local', localOnly: true, createdBy: world.uid, attempt: 1 },
            steps: { gather: { status: 'done' }, place: { status: 'done' } },
        },
        AT,
    );
    const kept = Object.fromEntries(Object.entries(golden).filter(([key]) => !['sensor', 'georef'].includes(key)));
    // No sharper scan: zooming onto a sheet then stays on the preview this spec uploads.
    const scan = Object.fromEntries(Object.entries(golden['scan'] as Record<string, unknown>).filter(([key]) => !key.startsWith('detail')));
    const archive = { kind: 'archive', archiveId: 'ar-0123456789abcdef', seriesId: 's-b250f2e03a5f', sheetCount: files };
    await world.emulators.setDocument(`cities/${world.city}/layerVersions/${SERIES}`, {
        ...kept,
        scan,
        ...{ layerId: LAYER, jobId: SERIES, origin, label: { ro: 'București hartă 1969' }, year: 1969, state: 'needs_gcps' },
        ...(origin === 'archive' ? { source: archive } : {}),
        help: { reason: 'low-confidence', note: 'n', at: AT },
        ...{ createdBy: world.uid, createdAt: AT, updatedBy: 'system:pipeline', updatedAt: AT },
    });
    return `cities/${world.city}/layerVersions/${SERIES}/sheets`;
}

test(
    'A parked series lists its sheets and opens its first one',
    { tag: ['@S-A240-HAPPY-PARKED-SHEETS', '@S-A240-HAPPY-SHEET-GEOREF', '@S-A240-HAPPY-STITCH-LIST'] },
    async ({ page, lang, content }) => {
        const sheets = await seedAtlas(content, 'archive');
        await page.goto(content.address(lang, `imagery/version/${SERIES}`, { map: false }));

        await page.getByRole('link', { name: text(lang, 'adminContent.georef.sheet.fitSheets') }).click();
        await expect(page.getByRole('button', { name: text(lang, 'adminContent.georef.sheet.list') })).toBeVisible({
            timeout: FUNCTIONS_TIMEOUT_MS,
        });
        await expectStateSound(page, adminVisit('georef.sheets-missing', lang));
        await page.getByRole('button', { name: text(lang, 'adminContent.georef.sheet.list') }).click();

        const place = text(lang, 'adminContent.georef.sheet.place', { position: '1', total: '2', name: 'pag-001.tif' });
        await expect(page.getByText(place)).toBeVisible({ timeout: FUNCTIONS_TIMEOUT_MS });
        await expectStateSound(page, adminVisit('georef.sheet', lang));
        await page.getByRole('link', { name: text(lang, 'adminContent.georef.sheet.next') }).click();
        await expect(
            page.getByText(text(lang, 'adminContent.georef.sheet.place', { position: '2', total: '2', name: 'pag-002.tif' })),
        ).toBeVisible();

        await page.getByRole('button', { name: text(lang, 'adminContent.georef.sheet.exclude') }).click();
        await expect
            .poll(async () => (await content.emulators.document(`${sheets}/s0001`))?.['excluded'], { timeout: FUNCTIONS_TIMEOUT_MS })
            .toBe(true);
        await expect(page.getByRole('button', { name: text(lang, 'adminContent.georef.sheet.include') })).toBeVisible({
            timeout: FUNCTIONS_TIMEOUT_MS,
        });
    },
);

test(
    'A frame that is not a series cannot be fitted sheet by sheet',
    { tag: ['@S-A240-BAD-SHEET-GEOREF', '@S-A240-BAD-PARKED-SHEETS'] },
    async ({ page, lang, content, consoleErrors }) => {
        await seedAtlas(content, 'usgs');
        await page.goto(content.address(lang, `imagery/version/${SERIES}`, { map: false }));
        await expect(page.getByRole('heading').first()).toBeVisible({ timeout: FUNCTIONS_TIMEOUT_MS });
        await expect(page.getByRole('link', { name: text(lang, 'adminContent.georef.sheet.fitSheets') })).toHaveCount(0);

        await page.goto(content.address(lang, `georef/${SERIES}/s0000`, { map: false }));
        await page.getByRole('button', { name: text(lang, 'adminContent.georef.sheet.list') }).click();
        await expect(page.getByText(translateApiError(lang, 'apiError.imagery.notSeries'))).toBeVisible({ timeout: FUNCTIONS_TIMEOUT_MS });
        // The refusal is the callable's 400, which the browser logs.
        expect(consoleErrors.takeMatching(/status of 400 .*imagery-applySheets/)).toHaveLength(1);
    },
);

test('A single-sheet archive offers whole-map fitting', { tag: '@S-A240-BAD-STITCH-LIST' }, async ({ page, lang, content }) => {
    await seedAtlas(content, 'archive', 1);
    await page.goto(content.address(lang, `imagery/version/${SERIES}`, { map: false }));
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: FUNCTIONS_TIMEOUT_MS });
    await expect(page.getByRole('link', { name: text(lang, 'adminContent.georef.sheet.fitSheets') })).toHaveCount(0);
});
