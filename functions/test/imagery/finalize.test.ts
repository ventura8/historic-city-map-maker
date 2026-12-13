/**
 * The finalize step (`functions/src/imagery/finalize.ts`, `docs/research/M3-interfaces.md` §2.2): a first published
 * version creates its layer with the kind, attribution and provenance its source says (a USGS frame, an uploaded plan or
 * photograph, a rendition without a source of its own), and nothing happens when the job or its render is gone.
 */
import { DEM_ATTRIBUTION, USGS_ATTRIBUTION, type JobDoc, type LayerVersionDoc } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { finalizeVersion } from '../../src/imagery/finalize.js';
import {
    CITY,
    MAPBOX_USER,
    NOW,
    at,
    goldenGeoref,
    goldenOutput,
    readLayer,
    readUsage,
    readyWorld,
    renderedVersion,
    seedJob,
    seedLayer,
    seedVersion,
} from './world.js';

const JOB = 'up-plan1911';
const LAYER = 'planul-bucurestilor-1911';
const SENSOR = 'KH-4A' as const;
const ARCHIVE = 'ar-0123456789abcdef';
const SERIES = 's-0123456789ab';
const TILESET = `${MAPBOX_USER}.hcm-${CITY}-${LAYER}`;

function job(): JobDoc {
    return {
        type: 'geotiff-import',
        status: 'mts_processing',
        params: { uploadPath: 'uploads/rasters/bucharest/u/up-plan1911/Qx7mP2rT9w.tif', replaces: false },
        createdBy: 'u-admin',
        createdAt: at(NOW),
        layerId: LAYER,
        versionId: JOB,
        mapboxJobId: 'mts-1',
        updatedBy: 'system:imagery',
        updatedAt: at(NOW),
    };
}

function uploaded(overrides: Partial<LayerVersionDoc> = {}): LayerVersionDoc {
    return renderedVersion({
        layerId: LAYER,
        jobId: JOB,
        origin: 'upload',
        state: 'publishing',
        approval: { auto: false, by: 'u-admin', at: at(NOW) },
        source: {
            kind: 'upload',
            uploadPath: 'uploads/rasters/bucharest/u/up-plan1911/Qx7mP2rT9w.tif',
            originalName: 'Planul Bucureștilor 1911.tif',
            bytes: 10,
        },
        label: { ro: 'Planul Bucureștilor 1911' },
        year: 1911,
        date: undefined,
        sensor: undefined,
        georef: { method: 'embedded', transform: 'affine', gcps: [] },
        ...overrides,
    });
}

async function finish(version: LayerVersionDoc) {
    const world = await readyWorld();
    await seedJob(world, JOB, job());
    await seedVersion(world, JOB, version);
    const done = await finalizeVersion(world.deps, {
        cityId: CITY,
        jobId: JOB,
        versionId: JOB,
        origin: 'mts',
        tilesetId: TILESET,
        sourceId: `hcm-${CITY}-${LAYER}`,
    });
    return { world, done };
}

describe('layer visibility after publication', () => {
    it.each([
        [2000, 20],
        [20000, 16],
    ])('publishes the rendered zoom for a 1:%i scan @S-A17-HAPPY-REPUBLISH', async (_scale, maxzoom) => {
        const { world } = await finish(uploaded({ output: { ...goldenOutput(), maxzoom } }));

        expect(await readLayer(world, LAYER)).toMatchObject({ currentVersion: JOB, maxzoom });
    });

    it.each([true, false])('manual publish shows the layer (was public: %s) @S-A17-HAPPY-REPUBLISH', async (published) => {
        const world = await readyWorld();
        await seedJob(world, JOB, job());
        await seedLayer(world, LAYER, { published, ...(published ? {} : { retired: { by: 'jn-previous', at: at(NOW) } }) });
        await seedVersion(world, JOB, uploaded());

        await finalizeVersion(world.deps, { cityId: CITY, jobId: JOB, versionId: JOB, origin: 'mts', tilesetId: TILESET });

        const layer = await readLayer(world, LAYER);
        expect(layer).toMatchObject({ published: true, currentVersion: JOB });
        expect(layer?.retired).toBeUndefined();
    });

    it('automatic publication preserves a hidden layer @S-A17-BAD-HIDDEN-AUTO', async () => {
        const world = await readyWorld();
        await seedJob(world, JOB, job());
        await seedLayer(world, LAYER, { published: false });
        await seedVersion(world, JOB, uploaded({ approval: { auto: true, by: 'system:imagery', at: at(NOW) } }));

        await finalizeVersion(world.deps, { cityId: CITY, jobId: JOB, versionId: JOB, origin: 'mts', tilesetId: TILESET });

        expect(await readLayer(world, LAYER)).toMatchObject({ published: false, currentVersion: JOB });
    });
});

describe('finalizeVersion', () => {
    it('happyPath_anUploadedPlanBecomesAMapLayerCreditedToItsFile', async () => {
        const { world, done } = await finish(uploaded());

        expect(done).toBe(true);
        const layer = await readLayer(world, LAYER);
        expect(layer).toMatchObject({
            kind: 'map',
            attribution: 'Planul Bucureștilor 1911.tif',
            year: 1911,
            provenance: { georef: { method: 'embedded' } },
        });
        expect(layer?.provenance?.georef?.gcpCount).toBeUndefined();
        expect(layer?.sensor).toBeUndefined();
        expect(layer?.date).toBeUndefined();
        expect(await readUsage(world, '2026-10')).toMatchObject({ computeUnits: 0, publishes: 1, computeUnitBudget: 20 });
    });

    it('happyPath_anUploadWithoutItsNameIsAnAerialCreditedToItsLabel', async () => {
        const { world } = await finish(
            uploaded({
                source: { kind: 'upload', uploadPath: 'uploads/rasters/bucharest/u/up-plan1911/Qx7mP2rT9w.tif', bytes: 10 },
                label: { ro: 'Fotografie aeriană deasupra Cotrocenilor' },
                georef: undefined,
                estimate: { computeUnits: 2, precision: '30cm', areaKm2: 50, at: at(NOW) },
            }),
        );

        const layer = await readLayer(world, LAYER);
        expect(layer).toMatchObject({ kind: 'aerial', attribution: 'Fotografie aeriană deasupra Cotrocenilor' });
        expect(layer?.provenance).toEqual({});
        expect((await readUsage(world, '2026-10'))?.computeUnits).toBe(2);
    });

    it.each([
        ['Împărțirea administrativă a Bucureștilor', 'map'],
        ['Planul de sistematizare, 1935', 'map'],
        ['Zbor deasupra Cotrocenilor', 'map'],
        ['Ortofoto 2005', 'aerial'],
    ])('happyPath_anUploadNamed_%s_isA_%s @S-A33-HAPPY-LAYER-KIND', async (name, kind) => {
        const { world } = await finish(
            uploaded({
                source: { kind: 'upload', uploadPath: 'uploads/rasters/bucharest/u/up-plan1911/Qx7mP2rT9w.tif', bytes: 10 },
                label: { ro: name },
                georef: undefined,
                estimate: { computeUnits: 2, precision: '30cm', areaKm2: 50, at: at(NOW) },
            }),
        );

        expect((await readLayer(world, LAYER))?.kind).toBe(kind);
    });

    it('happyPath_aRenditionWithoutASourceKeepsTheLayersProvenance', async () => {
        const world = await readyWorld();
        await seedJob(world, JOB, job());
        await seedLayer(world, LAYER, { provenance: { usgsEntityId: 'DS1', usgsDataset: 'corona2', georef: { method: 'auto' } } });
        await seedVersion(
            world,
            JOB,
            uploaded({ source: undefined, origin: 'crop', georef: renderedVersion().georef, label: { ro: 'Harta 1911' } }),
        );

        await finalizeVersion(world.deps, { cityId: CITY, jobId: JOB, versionId: JOB, origin: 'mts', tilesetId: TILESET });

        expect((await readLayer(world, LAYER))?.provenance).toEqual({
            usgsEntityId: 'DS1',
            usgsDataset: 'corona2',
            georef: { method: 'auto', gcpCount: 6, checkpointRmseM: 8.9 },
        });
    });

    it('happyPath_aRenditionWithoutASourceOrACameraIsAMapWithoutUsgsCredit', async () => {
        // LESSONS 2026-11-22: four scanned maps of Bucharest showed USGS's credit; a scan without a camera is not a USGS frame.
        const { world } = await finish(uploaded({ source: undefined, origin: 'regeoref', label: { ro: 'Harta orașului' } }));

        const layer = await readLayer(world, LAYER);
        expect(layer?.kind).toBe('map');
        expect(layer?.attribution).toBeUndefined();
    });

    it('happyPath_aRenditionOfACameraFrameKeepsUsgsCredit', async () => {
        const { world } = await finish(uploaded({ source: undefined, origin: 'regeoref', sensor: SENSOR }));

        expect((await readLayer(world, LAYER))?.attribution).toBe(USGS_ATTRIBUTION);
    });

    it('badPath_anArchiveScanWithoutRightsCarriesNoUsgsCredit', async () => {
        const source = { kind: 'archive' as const, archiveId: ARCHIVE, seriesId: SERIES, sheetCount: 1 };
        const { world } = await finish(uploaded({ source, origin: 'archive', georef: undefined }));

        const layer = await readLayer(world, LAYER);
        expect(layer?.kind).toBe('map');
        expect(layer?.attribution).toBeUndefined();
    });

    it('happyPath_aFrameFittedOverTerrainCreditsTheSurfaceModel @S-P06-HAPPY-TERRAIN', async () => {
        const axes = { line: 400, samp: 600, lat: 44.43, lng: 26.1, height: 90 };
        const set = Array.from({ length: 20 }, (_, index) => (index === 0 ? 1 : 0));
        const rpc = { offset: axes, scale: axes, lineNum: set, lineDen: set, sampNum: set, sampDen: set };
        const heights = { left: 2.9e6, top: 5.5e6, cell: 420, columns: 2, rows: 2, baseDm: 512, valuesDm: 'AAAAAAAAAAA=' };
        const georef = { ...goldenGeoref(), terrain: { source: 'glo30' as const, reliefM: 6.45, rpc, heights } };

        const { world } = await finish(uploaded({ source: undefined, origin: 'regeoref', sensor: SENSOR, georef }));

        expect((await readLayer(world, LAYER))?.attribution).toBe(`${USGS_ATTRIBUTION}; ${DEM_ATTRIBUTION}`);
    });

    it('badPath_nothingIsFinalizedWhenTheJobOrItsRenderIsGone', async () => {
        const world = await readyWorld();
        await seedVersion(world, JOB, uploaded());

        const withoutJob = await finalizeVersion(world.deps, {
            cityId: CITY,
            jobId: JOB,
            versionId: JOB,
            origin: 'mts',
            tilesetId: TILESET,
        });
        await seedJob(world, JOB, job());
        const withoutRender = await finalizeVersion(world.deps, {
            cityId: CITY,
            jobId: JOB,
            versionId: 'none',
            origin: 'mts',
            tilesetId: TILESET,
        });

        expect([withoutJob, withoutRender]).toEqual([false, false]);
        expect(await readLayer(world, LAYER)).toBeUndefined();
    });
});
