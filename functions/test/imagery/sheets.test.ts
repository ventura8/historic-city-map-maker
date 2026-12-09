/**
 * M20 §24 (`functions/src/imagery/sheets.ts`): per-sheet georeferencing of an archive series. One sheet's pairs are refitted and kept
 * on the sheet, a sheet is excluded and brought back, and the series is rendered again with each sheet's own transform.
 */
import { FIRESTORE_PATHS, versionSheetDocSchema, type LayerVersionDoc, type VersionSheetDoc } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { omit } from '../../src/api/objects.js';
import { applySheetsFunction, excludeSheetFunction, saveSheetGcpsFunction } from '../../src/imagery/sheets.js';
import { failureOf } from '../admin/world.js';
import { adminCall } from '../publish/fakes.js';
import {
    CITY,
    NOW,
    at,
    goldenGeoref,
    readJob,
    readVersion,
    readyWorld,
    renderedVersion,
    seedLayer,
    seedVersion,
    type ImageryWorld,
} from './world.js';

const BASE = 'ar-mwqyrtp8-bucuresti-harta-1969';
const LAYER = 'bucuresti-harta-1969';
const SHEET = 's0007';
const SOURCE = {
    kind: 'archive',
    archiveId: 'ar-0123456789abcdef',
    seriesId: 's-b250f2e03a5f',
    sheetCount: 144,
    placedCount: 144,
} as const;

const PUBLISHED: Partial<LayerVersionDoc> = {
    state: 'published',
    own: { path: `tiles/${CITY}/${LAYER}/${BASE}.pmtiles`, url: 'https://example.test/t.pmtiles', bytes: 1000, publishedAt: at(NOW) },
};

function series(overrides: Partial<LayerVersionDoc> = {}): LayerVersionDoc {
    return renderedVersion({
        layerId: LAYER,
        jobId: BASE,
        origin: 'archive',
        source: SOURCE,
        georef: { ...goldenGeoref(), method: 'gcps' },
        ...overrides,
    });
}

function sheet(overrides: Partial<VersionSheetDoc> = {}): VersionSheetDoc {
    const scan = series().scan;
    const box = { x: 0, y: 0, width: scan?.width ?? 1, height: scan?.height ?? 1 };
    return { index: 7, name: 'Atlas/pag-008.tif', box, wholeMapErrorM: 94, updatedBy: 'system:pipeline', updatedAt: at(NOW), ...overrides };
}

async function world(
    version: Partial<LayerVersionDoc> = {},
    sheets: Record<string, VersionSheetDoc> = { [SHEET]: sheet() },
    drop: readonly ('source' | 'georef')[] = [],
): Promise<ImageryWorld> {
    const ready = await readyWorld();
    await seedVersion(ready, BASE, omit(series(version), drop));
    await seedLayer(ready, LAYER, { currentVersion: BASE });
    for (const [id, data] of Object.entries(sheets)) {
        await ready.deps.documents.set(FIRESTORE_PATHS.versionSheet(CITY, BASE, id), versionSheetDocSchema, data);
    }
    return ready;
}

function readSheet(ready: ImageryWorld, id = SHEET) {
    return ready.deps.documents.get(FIRESTORE_PATHS.versionSheet(CITY, BASE, id), versionSheetDocSchema);
}

function points(ready: ImageryWorld, gcps = goldenGeoref().gcps, sheetId = SHEET) {
    const transform = goldenGeoref().transform;
    return saveSheetGcpsFunction(() => ready.deps).run(adminCall({ cityId: CITY, versionId: BASE, sheetId, transform, gcps }));
}

function exclude(ready: ImageryWorld, excluded: boolean, sheetId = SHEET) {
    return excludeSheetFunction(() => ready.deps).run(adminCall({ cityId: CITY, versionId: BASE, sheetId, excluded }));
}

function apply(ready: ImageryWorld) {
    return applySheetsFunction(() => ready.deps).run(adminCall({ cityId: CITY, versionId: BASE }));
}

describe('imagery.saveSheetGcps: one sheet fitted on its own', () => {
    it('happyPath_aSheetKeepsItsOwnPairsAndFit @S-A240-HAPPY-SHEET-POINTS', async () => {
        const ready = await world();

        const answer = await points(ready);

        const saved = await readSheet(ready);
        expect(saved?.georef).toMatchObject({ method: 'gcps', transform: goldenGeoref().transform });
        expect(answer).toMatchObject({ sheetId: SHEET, fitRmseM: saved?.georef?.fitRmseM });
        expect(saved).toMatchObject({ wholeMapErrorM: 94, updatedBy: 'u-admin' });
        expect((await readVersion(ready, BASE))?.state).toBe('awaiting_approval');
    });

    it('badPath_aPairOutsideTheSheetIsRefused @S-A240-BAD-SHEET-POINT-OUTSIDE', async () => {
        const ready = await world({}, { [SHEET]: sheet({ box: { x: 0, y: 0, width: 2, height: 2 } }) });

        expect(await failureOf(points(ready))).toMatchObject({ details: { code: 'apiError.imagery.gcpOutsideSheet' } });
        expect((await readSheet(ready))?.georef).toBeUndefined();
    });

    it('badPath_aPairOutsideTheCityIsRefused', async () => {
        const ready = await world();
        const far = goldenGeoref().gcps.map((gcp) => ({ ...gcp, geo: { lat: 10, lng: 10 } }));

        expect(await failureOf(points(ready, far))).toMatchObject({ details: { code: 'apiError.imagery.gcpOutside' } });
    });

    it('badPath_aMissingSheetAVersionNotASeriesOrNotRenderedIsRefused @S-A240-BAD-SHEET-POINT-OUTSIDE', async () => {
        const ready = await world();
        expect(await failureOf(points(ready, goldenGeoref().gcps, 's0099'))).toMatchObject({ details: { code: 'apiError.notFound' } });
        const usgs = await world({ origin: 'usgs' }, undefined, ['source']);
        expect(await failureOf(points(usgs))).toMatchObject({ details: { code: 'apiError.imagery.notSeries' } });
        const running = await world({ state: 'processing' });
        expect(await failureOf(points(running))).toMatchObject({ details: { code: 'apiError.imagery.versionState' } });
    });
});

describe('imagery.excludeSheet', () => {
    it('happyPath_aSheetIsExcludedAndBroughtBack @S-A240-HAPPY-EXCLUDE-SHEET', async () => {
        const ready = await world();

        expect(await exclude(ready, true)).toEqual({ sheetId: SHEET, excluded: true });
        expect((await readSheet(ready))?.excluded).toBe(true);
        await exclude(ready, false);
        expect(await readSheet(ready)).not.toHaveProperty('excluded');
    });

    it('badPath_anUnknownSheetIsNotFound @S-A240-BAD-EXCLUDE-ALL', async () => {
        const ready = await world();

        expect(await failureOf(exclude(ready, true, 's0099'))).toMatchObject({ details: { code: 'apiError.notFound' } });
    });
});

describe('imagery.applySheets', () => {
    it('happyPath_theSeriesIsRenderedAgainReadingItsSheets @S-A240-HAPPY-APPLY-SHEETS', async () => {
        const ready = await world(PUBLISHED);

        const { jobId } = await apply(ready);

        const job = await readJob(ready, jobId);
        expect(job).toMatchObject({ type: 'regeoref', runOn: 'local', localOnly: true });
        expect(job?.params).toMatchObject({ basedOn: BASE, sheetsFrom: BASE, originalArchiveId: SOURCE.archiveId });
        expect((await readVersion(ready, jobId))?.state).toBe('processing');
    });

    it('happyPath_aSeriesWithoutGeometryRebuildsFromTheOriginals @S-A240-HAPPY-APPLY-SHEETS', async () => {
        const ready = await world(PUBLISHED, {});

        const { jobId } = await apply(ready);
        expect((await readJob(ready, jobId))?.params).toMatchObject({ sheetsFrom: BASE, fullResolution: true });
    });

    it('badPath_everySheetExcludedDrawsNothing @S-A240-BAD-EXCLUDE-ALL', async () => {
        const ready = await world(PUBLISHED, { [SHEET]: sheet({ excluded: true }), s0008: sheet({ index: 8, excluded: true }) });

        expect(await failureOf(apply(ready))).toMatchObject({ details: { code: 'apiError.imagery.allSheetsExcluded' } });
    });

    it('badPath_aSeriesWithoutAFitOrNotRenderedIsRefused @S-A240-BAD-EXCLUDE-ALL', async () => {
        const unfitted = await world(PUBLISHED, undefined, ['georef']);
        expect(await failureOf(apply(unfitted))).toMatchObject({ details: { code: 'apiError.imagery.notSeries' } });
        const running = await world({ state: 'processing' });
        expect(await failureOf(apply(running))).toMatchObject({ details: { code: 'apiError.imagery.versionState' } });
    });
});
