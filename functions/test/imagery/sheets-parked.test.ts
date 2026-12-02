/**
 * M20 §24 (`functions/src/imagery/sheets-parked.ts`, `sheet-boxes.ts`): `imagery.applySheets` on a series parked for points (the 1969
 * atlas). The first call lists its sheets from its parts record; a later one joins the sheets' own pairs and resumes the waiting job.
 */
import { FIRESTORE_PATHS, RASTER_PATHS, versionSheetDocSchema, type JobDoc, type LayerVersionDoc, type VersionSheetDoc } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { boxOn, parseParts } from '../../src/imagery/sheet-boxes.js';
import { joinedPairs } from '../../src/imagery/sheets-parked.js';
import { applySheetsFunction } from '../../src/imagery/sheets.js';
import { failureOf } from '../admin/world.js';
import { adminCall } from '../publish/fakes.js';
import {
    CITY,
    NOW,
    at,
    goldenGeoref,
    needsGcpsVersion,
    readJob,
    readVersion,
    readyWorld,
    seedJob,
    seedVersion,
    type ImageryWorld,
} from './world.js';

const ID = 'ar-mwqyrtp8-bucuresti-harta-1969';
const LAYER = 'bucuresti-harta-1969';
const SOURCE = { kind: 'archive', archiveId: 'ar-0123456789abcdef', seriesId: 's-b250f2e03a5f', sheetCount: 2, placedCount: 2 } as const;
const IDENTITY = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
];
const PARTS = {
    size: [400, 300],
    parts: [
        { path: '/work/Harti/1969/pag-001.tif', box: [0, 0, 200, 300], matrix: IDENTITY },
        {
            path: '/work/Harti/1969/pag-002.tif',
            box: [0, 0, 200, 300],
            matrix: [
                [1, 0, 200],
                [0, 1, 0],
                [0, 0, 1],
            ],
        },
    ],
};

function parkedVersion(): LayerVersionDoc {
    const base = needsGcpsVersion();
    const scan = { ...base.scan, path: RASTER_PATHS.version(CITY, LAYER, ID, 'scan.tif'), width: 8000, height: 6000 } as NonNullable<
        LayerVersionDoc['scan']
    >;
    return {
        ...base,
        layerId: LAYER,
        jobId: ID,
        origin: 'archive',
        source: SOURCE,
        scan,
        help: { reason: 'low-confidence', note: 'n', at: at(NOW) },
    };
}

function waitingJob(): JobDoc {
    const params = {
        archiveId: SOURCE.archiveId,
        seriesId: SOURCE.seriesId,
        class: 'atlas',
        sheets: 2,
        encoding: 'grey',
        order: 0,
        referenceLayerIds: [],
    };
    return {
        type: 'archive-series',
        status: 'awaiting_gcps',
        params,
        createdBy: 'u-admin',
        createdAt: at(NOW),
        layerId: LAYER,
        versionId: ID,
        runOn: 'local',
        localOnly: true,
        attempt: 3,
        steps: { gather: { status: 'done' }, place: { status: 'done' } },
        updatedBy: 'system:pipeline',
        updatedAt: at(NOW),
    };
}

async function world(parts: unknown = PARTS): Promise<ImageryWorld> {
    // `null`: no parts record at all.
    const ready = await readyWorld();
    await seedVersion(ready, ID, parkedVersion());
    await seedJob(ready, ID, waitingJob());
    if (parts !== null) {
        const bytes = new TextEncoder().encode(typeof parts === 'string' ? parts : JSON.stringify(parts));
        await ready.deps.blobs.write('private', RASTER_PATHS.version(CITY, LAYER, ID, 'parts.json'), bytes, {
            contentType: 'application/json',
        });
    }
    return ready;
}

function apply(ready: ImageryWorld) {
    return applySheetsFunction(() => ready.deps).run(adminCall({ cityId: CITY, versionId: ID }));
}

function readSheet(ready: ImageryWorld, id: string) {
    return ready.deps.documents.get(FIRESTORE_PATHS.versionSheet(CITY, ID, id), versionSheetDocSchema);
}

async function seedSheet(ready: ImageryWorld, id: string, data: Partial<VersionSheetDoc>): Promise<void> {
    const sheet: VersionSheetDoc = {
        index: 0,
        name: 'p',
        box: { x: 0, y: 0, width: 8000, height: 6000 },
        updatedBy: 'u',
        updatedAt: at(NOW),
        ...data,
    };
    await ready.deps.documents.set(FIRESTORE_PATHS.versionSheet(CITY, ID, id), versionSheetDocSchema, sheet);
}

describe('imagery.applySheets on a series parked for points', () => {
    it('happyPath_theFirstCallListsTheSheetsFromThePartsRecord @S-A240-HAPPY-PARKED-SHEETS', async () => {
        const ready = await world();

        const answer = await apply(ready);

        expect(answer).toEqual({ jobId: ID, versionId: ID, listed: 2 });
        expect(await readSheet(ready, 's0000')).toMatchObject({
            index: 0,
            name: 'pag-001.tif',
            box: { x: 0, y: 0, width: 4000, height: 6000 },
        });
        expect(await readSheet(ready, 's0001')).toMatchObject({
            index: 1,
            name: 'pag-002.tif',
            box: { x: 4000, y: 0, width: 4000, height: 6000 },
        });
        expect((await readVersion(ready, ID))?.state).toBe('needs_gcps');
    });

    it('happyPath_aLaterCallJoinsTheSheetsPairsAndResumesTheJob @S-A240-HAPPY-PARKED-SHEETS', async () => {
        const ready = await world();
        const georef = { ...goldenGeoref(), method: 'gcps' as const };
        await seedSheet(ready, 's0000', { georef });
        const moved = georef.gcps.map((gcp) => ({
            ...gcp,
            pixel: { x: gcp.pixel.x + 40, y: gcp.pixel.y + 30 },
            geo: { lat: gcp.geo.lat - 0.001, lng: gcp.geo.lng + 0.002 },
        }));
        await seedSheet(ready, 's0001', { index: 1, georef: { ...georef, gcps: moved } });
        await seedSheet(ready, 's0002', { index: 2, georef, excluded: true });

        await apply(ready);

        const version = await readVersion(ready, ID);
        expect(version).toMatchObject({ state: 'processing', georef: { method: 'gcps', transform: 'tps' } });
        expect(version?.georef?.gcps).toHaveLength(georef.gcps.filter((gcp) => gcp.enabled).length * 2);
        const job = await readJob(ready, ID);
        expect(job).toMatchObject({ status: 'queued', attempt: 2, params: { sheetsFrom: ID }, steps: { place: { status: 'pending' } } });
    });

    it('badPath_noPartsRecordFewPairsOrEverySheetExcludedIsRefused @S-A240-BAD-PARKED-SHEETS', async () => {
        expect(await failureOf(apply(await world(null)))).toMatchObject({ details: { code: 'apiError.imagery.notSeries' } });
        expect(await failureOf(apply(await world('not json')))).toMatchObject({ details: { code: 'apiError.imagery.notSeries' } });
        expect(await failureOf(apply(await world({ size: [1, 1], parts: [{ path: 1 }] })))).toMatchObject({
            details: { code: 'apiError.imagery.notSeries' },
        });
        const few = await world();
        await seedSheet(few, 's0000', {});
        expect(await failureOf(apply(few))).toMatchObject({ details: { code: 'apiError.imagery.tooFewGcps' } });
        const excluded = await world();
        await seedSheet(excluded, 's0000', { excluded: true });
        expect(await failureOf(apply(excluded))).toMatchObject({ details: { code: 'apiError.imagery.allSheetsExcluded' } });
        expect((await readJob(excluded, ID))?.status).toBe('awaiting_gcps');
    });

    it('boxes_followAClipAndStayOnTheScan', () => {
        const { size, parts } = parseParts(
            new TextEncoder().encode(
                JSON.stringify({
                    size: [100, 100],
                    parts: [
                        {
                            path: 'a.tif',
                            box: [0, 0, 10, 10],
                            matrix: IDENTITY,
                            clip: [
                                [-5, 0],
                                [50, 0],
                                [50, 120],
                            ],
                        },
                    ],
                }),
            ),
        );
        const [part] = parts;
        expect(part === undefined ? undefined : boxOn(part, size, { width: 200, height: 200 })).toEqual({
            x: 0,
            y: 0,
            width: 100,
            height: 200,
        });
        expect(
            joinedPairs([
                {
                    id: 's0000',
                    data: { index: 0, name: 'p', box: { x: 0, y: 0, width: 1, height: 1 }, updatedBy: 'u', updatedAt: at(NOW) },
                },
            ]),
        ).toEqual([]);
    });

    it('boxes_aMatrixWithNoPerspectiveRowIsTakenAsAffine', () => {
        const flat = [
            [1, 0, 0],
            [0, 1, 0],
            [0, 0, 0],
        ];
        const { size, parts } = parseParts(
            new TextEncoder().encode(JSON.stringify({ size: [100, 100], parts: [{ path: 'a.tif', box: [0, 0, 10, 20], matrix: flat }] })),
        );
        const [part] = parts;

        expect(part === undefined ? undefined : boxOn(part, size, { width: 200, height: 200 })).toEqual({
            x: 0,
            y: 0,
            width: 20,
            height: 40,
        });
    });
});
