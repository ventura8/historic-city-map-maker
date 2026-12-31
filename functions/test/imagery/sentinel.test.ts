import { FIRESTORE_PATHS, jobDocSchema } from '@hcm/shared';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../src/api/api-error.js';
import { autumnSentinel, sentinelImportFunction, startSentinel } from '../../src/imagery/sentinel-import.js';
import { adminCall } from '../publish/fakes.js';
import { CITY, NOW, imageryWorld, readVersion, readyWorld, runningJob, seedCity, seedGuard, seedJob, seedLayer } from './world.js';

describe('Sentinel-2 summer imports', () => {
    it('reuses the autumn job for a manual request', async () => {
        const { deps } = await readyWorld();
        const now = new Date(NOW);
        const year = now.getUTCFullYear();
        await autumnSentinel(deps, CITY, now);
        const { jobId } = await startSentinel(deps, { cityId: CITY, year }, 'owner');
        expect(await deps.documents.get(FIRESTORE_PATHS.job(CITY, jobId), jobDocSchema)).toMatchObject({
            type: 'sentinel-import',
            createdBy: 'system:imagery',
            params: { year },
        });
        expect((await deps.documents.query(FIRESTORE_PATHS.jobs(CITY), jobDocSchema)).documents).toHaveLength(1);
    });

    it('imports in southern autumn and leaves an existing dated layer alone', async () => {
        const world = await readyWorld('2026-03-15T12:00:00Z');
        await seedCity(world, { bounds: { west: 18, east: 19, south: -35, north: -34 } });
        await autumnSentinel(world.deps, CITY, world.deps.clock.now());
        expect(await readVersion(world, 'sentinel-2-2026')).toMatchObject({ origin: 'sentinel', year: 2026 });
        await seedLayer(world, 'sentinel-2-2017-02-13', { year: 2017 });
        await expect(startSentinel(world.deps, { cityId: CITY, year: 2017 }, 'owner')).rejects.toMatchObject({
            code: 'apiError.imagery.alreadyImported',
        });
        expect(await readVersion(world, 'sentinel-2-2017')).toBeUndefined();
    });

    it('waits outside autumn and refuses unavailable years and a paused budget', async () => {
        const world = await readyWorld();
        await autumnSentinel(world.deps, CITY, new Date('2026-07-12T12:00:00Z'));
        expect(await readVersion(world, 'sentinel-2-2026')).toBeUndefined();
        for (const year of [2014, 2027]) {
            await expect(startSentinel(world.deps, { cityId: CITY, year }, 'owner')).rejects.toMatchObject({
                code: 'apiError.invalidRequest',
            });
        }
        await seedGuard(world, 'red');
        await expect(startSentinel(world.deps, { cityId: CITY, year: 2015 }, 'owner')).rejects.toMatchObject({
            code: 'apiError.guardPaused',
        });
    });
});

describe('Sentinel scheduled and manual requests', () => {
    it('happyPath_theCallableReturnsTheExistingJobLayer', async () => {
        const world = await readyWorld();
        await seedJob(world, 'sentinel-2-2020', runningJob({ layerId: 'published-summer' }));
        const result = await sentinelImportFunction(() => world.deps).run(adminCall({ cityId: CITY, year: 2020 }));
        expect(result).toEqual({ jobId: 'sentinel-2-2020', versionId: 'sentinel-2-2020', layerId: 'published-summer' });
    });

    it('happyPath_aJobWithoutALayerUsesItsStableYearId', async () => {
        const world = await readyWorld();
        const job = runningJob({ layerId: undefined });
        await seedJob(world, 'sentinel-2-2020', job);
        expect(await startSentinel(world.deps, { cityId: CITY, year: 2020 }, 'owner')).toMatchObject({ layerId: 'sentinel-2-2020' });
    });

    it('badPath_aMissingCityOrTheOtherHemisphereDoesNotStartWork', async () => {
        const missing = imageryWorld();
        await autumnSentinel(missing.deps, CITY, new Date(NOW));
        expect(await readVersion(missing, 'sentinel-2-2026')).toBeUndefined();
        const world = await readyWorld();
        await autumnSentinel(world.deps, CITY, new Date('2026-03-15T12:00:00Z'));
        expect(await readVersion(world, 'sentinel-2-2026')).toBeUndefined();
    });

    it('badPath_aRenamedSentinelLayerIsStillRecognizedByItsSource', async () => {
        const world = await readyWorld();
        await seedLayer(world, 'unrelated', { year: 2020 });
        await seedLayer(world, 'renamed', {
            year: 2020,
            rights: { licence: 'CC-BY-4.0', source: { label: 'Copernicus Sentinel-2 (ESA)' } },
        });
        await expect(startSentinel(world.deps, { cityId: CITY, year: 2020 }, 'owner')).rejects.toMatchObject({
            code: 'apiError.imagery.alreadyImported',
        });
        expect(await readVersion(world, 'sentinel-2-2020')).toBeUndefined();
    });

    it('badPath_autumnSkipsABudgetHoldWithoutCreatingWork', async () => {
        const world = await readyWorld();
        await seedGuard(world, 'red');
        await autumnSentinel(world.deps, CITY, new Date(NOW));
        expect(await readVersion(world, 'sentinel-2-2026')).toBeUndefined();
    });

    it.each([new Error('store unavailable'), new ApiError('apiError.notFound')])(
        'badPath_autumnPropagatesUnexpectedStorageFailures',
        async (error) => {
            const world = await readyWorld();
            vi.spyOn(world.deps.documents, 'query').mockRejectedValueOnce(error);
            await expect(autumnSentinel(world.deps, CITY, new Date(NOW))).rejects.toBe(error);
            expect(await readVersion(world, 'sentinel-2-2026')).toBeUndefined();
        },
    );
});

describe('Sentinel concurrent requests', () => {
    it('happyPath_keepsTheJobCreatedBeforeItsTransactionStarts', async () => {
        const world = await readyWorld();
        const transaction = world.deps.documents.transaction.bind(world.deps.documents);
        vi.spyOn(world.deps.documents, 'transaction').mockImplementationOnce(async (work) => {
            await seedJob(world, 'sentinel-2-2020', runningJob({ createdBy: 'other-owner' }));
            return transaction(work);
        });
        expect(await startSentinel(world.deps, { cityId: CITY, year: 2020 }, 'owner')).toMatchObject({ jobId: 'sentinel-2-2020' });
        expect(await world.deps.documents.get(FIRESTORE_PATHS.job(CITY, 'sentinel-2-2020'), jobDocSchema)).toMatchObject({
            createdBy: 'other-owner',
        });
        expect(await readVersion(world, 'sentinel-2-2020')).toBeUndefined();
    });
});
