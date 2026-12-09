/**
 * M20 §24 (`functions/src/imagery/sheets-parked.ts`, `sheet-boxes.ts`): `imagery.applySheets` on a series parked for points (the 1969
 * atlas). The first call lists its sheets from its parts record; a later one joins the sheets' own pairs and resumes the waiting job.
 */
import { FIRESTORE_PATHS, RASTER_PATHS, versionSheetDocSchema, type JobDoc, type LayerVersionDoc, type VersionSheetDoc } from '@hcm/shared';
import { describe, expect, it, vi } from 'vitest';

import { archiveImportFunction } from '../../src/imagery/archive-import.js';
import { boxOn, layoutSheets, parseParts } from '../../src/imagery/sheet-boxes.js';
import { joinedPairs } from '../../src/imagery/sheets-parked.js';
import { applySheetsFunction } from '../../src/imagery/sheets.js';
import { UpstreamError } from '../../src/ports/errors.js';
import { failureOf } from '../admin/world.js';
import { adminCall } from '../publish/fakes.js';
import { ARCHIVE, archiveDoc, archiveSeries, seedArchive, seriesIdOf } from './archive-world.js';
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
    seedLayer,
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

    it('keeps the incoming series count when replacing a layer with a stitched plan', async () => {
        const world = await readyWorld();
        await seedArchive(world, { ...archiveDoc(1), series: [archiveSeries(0, { class: 'grid', files: 60 })] });
        await seedLayer(world, 'planul-1846');
        const series = [{ seriesId: seriesIdOf(0), include: true, replaces: 'planul-1846' }];
        const response = await archiveImportFunction(() => world.deps).run(adminCall({ cityId: CITY, archiveId: ARCHIVE, series }));
        const id = response.jobs[0]?.jobId ?? '';
        expect(await readVersion(world, id)).toMatchObject({ layerId: 'planul-1846', source: { kind: 'archive', sheetCount: 60 } });
        expect((await readJob(world, id))?.params).toMatchObject({ seriesId: seriesIdOf(0), sheets: 60 });
    });

    it('finishes a partial list without changing a sheet already edited', async () => {
        const ready = await world();
        await seedSheet(ready, 's0000', { excluded: true });
        const request = { cityId: CITY, versionId: ID, listOnly: true };
        expect(await applySheetsFunction(() => ready.deps).run(adminCall(request))).toMatchObject({ listed: 2 });
        expect(await readSheet(ready, 's0000')).toMatchObject({ excluded: true });
        expect(await readSheet(ready, 's0001')).toMatchObject({ name: 'pag-002.tif' });
    });

    it('queues the parked local worker when only the original series remains', async () => {
        const ready = await world(null);
        const version = parkedVersion();
        const stitched = {
            previewPath: 'stitched.jpg',
            width: 8000,
            height: 6000,
            previewScale: 0.1,
            method: 'grid' as const,
            parts: 60,
            joined: 60,
            leftOut: [],
            leftOutCount: 0,
        };
        await seedVersion(ready, ID, { ...version, help: { reason: 'low-confidence', note: 'grid', at: at(NOW), stitched } });
        expect(await apply(ready)).toEqual({ jobId: ID, versionId: ID });
        expect(await readJob(ready, ID)).toMatchObject({
            status: 'queued',
            params: { listSheets: true },
            steps: { place: { status: 'pending' } },
        });
        await ready.deps.documents.delete(FIRESTORE_PATHS.job(CITY, ID));
        expect(await failureOf(apply(ready))).toMatchObject({ details: { code: 'apiError.imagery.versionState' } });
    });

    it('happyPath_anUnreadableRecordOfAnOwnerLayoutQueuesItsRebuild @S-A240-HAPPY-UNREADABLE-RECORD', async () => {
        // The 1895-1899 plan (6 x 10 sheets, owner layout): a record the server cannot read refused "Fit sheet by sheet" (2026-12-09).
        const ready = await world('not json');
        const layout = new TextEncoder().encode(JSON.stringify({ revision: 4, sheets: [{}] }));
        await ready.deps.blobs.write('private', RASTER_PATHS.version(CITY, LAYER, ID, 'layout.json'), layout, {
            contentType: 'application/json',
        });
        const stitched = {
            previewPath: 'stitched.jpg',
            width: 8000,
            height: 6000,
            previewScale: 0.1,
            method: 'owner' as const,
            parts: 60,
            joined: 60,
            leftOut: [],
            leftOutCount: 0,
        };
        await seedVersion(ready, ID, { ...parkedVersion(), help: { reason: 'low-confidence', note: 'owner', at: at(NOW), stitched } });
        const warn = vi.spyOn(ready.deps.log, 'warn');
        expect(await apply(ready)).toEqual({ jobId: ID, versionId: ID });
        expect(await readJob(ready, ID)).toMatchObject({ status: 'queued', params: { listSheets: true } });
        expect(warn).toHaveBeenCalledWith('sheet record unreadable, rebuilt from the series', expect.objectContaining({ versionId: ID }));
    });

    it('keeps a transient storage failure distinct from a missing layout', async () => {
        const ready = await world(null);
        vi.spyOn(ready.deps.blobs, 'read').mockRejectedValueOnce(new UpstreamError('cloud-storage', 'unavailable'));
        expect(await failureOf(apply(ready))).toMatchObject({ details: { code: 'apiError.unavailable' } });
        expect((await readJob(ready, ID))?.status).toBe('awaiting_gcps');
    });

    it('rebuilds the sheet boxes from a legacy stitched job', async () => {
        const ready = await world(null);
        const bytes = new TextEncoder().encode(JSON.stringify(PARTS));
        await ready.deps.blobs.write('private', RASTER_PATHS.work(CITY, ID, 'stitched.tif.parts.json'), bytes, {
            contentType: 'application/json',
        });
        expect(await apply(ready)).toEqual({ jobId: ID, versionId: ID, listed: 2 });
        expect((await readSheet(ready, 's0001'))?.box).toEqual({ x: 4000, y: 0, width: 4000, height: 6000 });
    });
});

describe('applying per-sheet fits to a parked series', () => {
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
});

describe('sheet boxes on the saved mosaic', () => {
    it('uses the oriented placement of joined sheets from a legacy layout', () => {
        const scan = parkedVersion().scan;
        if (scan === undefined) {
            throw new Error('test fixture requires a scan');
        }
        const sheet = {
            name: 'series/b.tif',
            row: 0,
            col: 1,
            turn: 90,
            flip: true,
            source: 'name',
            width: 100,
            height: 300,
            matrix: [2, 0, 200, 0, 1, 0],
        };
        const layout = {
            revision: 1,
            rows: 1,
            cols: 2,
            width: 400,
            height: 300,
            seams: [],
            quality: { placedPct: 50, seamMedian: 1, seamRmsPx: 0, verdict: 'check' },
        };
        const bytes = (sheets: unknown[]) => new TextEncoder().encode(JSON.stringify({ ...layout, sheets }));
        expect(layoutSheets(bytes([{ ...sheet, out: 'no-frame' }, sheet]), scan)).toEqual([
            { id: 's0000', index: 0, name: 'b.tif', box: { x: 4000, y: 0, width: 4000, height: 6000 } },
        ]);
        expect(() => layoutSheets(bytes([{}]), scan)).toThrow();
        expect(() => layoutSheets(bytes([{ ...sheet, out: 'no-frame' }]), scan)).toThrow();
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
