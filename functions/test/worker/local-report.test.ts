/**
 * M20 §23, step 4 (`docs/research/M20-import-local.md` §23): the report of a queued replacement imports its one series over the
 * layer at once (`replaces`, §8.9), and the item becomes `waiting` with its version; no series, several, or a layer gone or busy end
 * it `failed` with why. Nothing reaches the map before the owner approves.
 */
import { FIRESTORE_PATHS, localImportDocSchema, type LocalImportDoc } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { archiveReportFunction } from '../../src/worker/archive-report.js';
import { ARCHIVE, archiveSeries } from '../imagery/archive-world.js';
import { readJob, readLayer, readVersion, renderedVersion, seedGuard, seedJob, seedLayer, seedVersion } from '../imagery/world.js';
import { CITY, WORKER, callAs, minutes, seedWorker, workerWorld, type WorkerWorld } from './world.js';

const ITEM = 'li-mwzz0000-plan-1911';
const LAYER = 'plan-1911';

async function reading(world: WorkerWorld): Promise<void> {
    await seedWorker(world);
    await world.deps.documents.set(FIRESTORE_PATHS.localImport(CITY, ITEM), localImportDocSchema, {
        layerId: LAYER,
        path: '/home/owner/Downloads/plan-1911.tif',
        state: 'reading',
        workerId: WORKER,
        createdBy: 'u-queuer',
        createdAt: minutes(-10),
        updatedBy: 'u-queuer',
        updatedAt: minutes(-10),
    });
}

function readItem(world: WorkerWorld): Promise<LocalImportDoc | undefined> {
    return world.deps.documents.get(FIRESTORE_PATHS.localImport(CITY, ITEM), localImportDocSchema);
}

function reportData(series = [archiveSeries(0, { yearLabel: '?' })]) {
    return {
        workerId: WORKER,
        archiveId: ARCHIVE,
        name: 'plan-1911.tif',
        source: 'folder',
        fileCount: series.length,
        bytes: 10,
        series,
        skipped: {},
        issues: [],
        localImportId: ITEM,
    };
}

function report(world: WorkerWorld, series = [archiveSeries(0, { yearLabel: '?' })]) {
    return callAs(world, archiveReportFunction, reportData(series));
}

describe('worker.archiveReport imports a queued replacement', () => {
    it('happyPath_itsOneSeriesJoinsTheLayerAndTheItemWaitsForApproval @S-A236-HAPPY-IMPORT', async () => {
        const world = await workerWorld();
        await reading(world);
        await seedLayer(world, LAYER, { year: 1911 });

        await report(world);

        const item = await readItem(world);
        expect(item).toMatchObject({ state: 'waiting', archiveId: ARCHIVE });
        const jobId = item?.jobId ?? '';
        expect(await readJob(world, jobId)).toMatchObject({
            type: 'archive-series',
            layerId: LAYER,
            runOn: 'local',
            createdBy: 'u-queuer',
        });
        expect(await readVersion(world, jobId)).toMatchObject({ layerId: LAYER, year: 1911 });
        expect(await readLayer(world, LAYER)).toMatchObject({ pendingVersion: jobId });
    });

    it.each<[string, readonly ReturnType<typeof archiveSeries>[], LocalImportDoc['reason']]>([
        ['noSeries', [archiveSeries(0, { action: 'skip', reason: 'not-a-map' })], 'no-series'],
        ['severalSeries', [archiveSeries(0), archiveSeries(1)], 'several-series'],
    ])('badPath_%sEndsTheItemFailedAndMakesNoJob @S-A236-BAD-IMPORT', async (_name, series, reason) => {
        const world = await workerWorld();
        await reading(world);
        await seedLayer(world, LAYER);

        await report(world, [...series]);

        expect(await readItem(world)).toMatchObject({ state: 'failed', reason });
        expect(await readLayer(world, LAYER)).not.toHaveProperty('pendingVersion');
    });

    it('badPath_aLayerBusyMeanwhileOrGoneOrAGuardRedFailsTheItemWithWhy @S-A236-BAD-IMPORT', async () => {
        const busy = await workerWorld();
        await reading(busy);
        await seedLayer(busy, LAYER);
        await seedJob(busy, 'rg-running', {
            type: 'archive-series',
            status: 'running',
            params: {},
            createdBy: 'u-admin',
            createdAt: minutes(-5),
            layerId: LAYER,
            versionId: 'rg-running',
            updatedBy: 'u-admin',
            updatedAt: minutes(-5),
        });
        await report(busy);
        expect(await readItem(busy)).toMatchObject({ state: 'failed', reason: 'layer-busy' });

        const pending = await workerWorld();
        await reading(pending);
        await seedLayer(pending, LAYER, { pendingVersion: 'rg-other' });
        await seedVersion(pending, 'rg-other', renderedVersion({ layerId: LAYER }));
        await report(pending);
        expect(await readItem(pending)).toMatchObject({ state: 'failed', reason: 'layer-busy' });

        const red = await workerWorld();
        await reading(red);
        await seedLayer(red, LAYER);
        await seedGuard(red, 'red');
        await report(red);
        expect(await readItem(red)).toMatchObject({ state: 'failed', reason: 'import-refused' });
    });

    it('badPath_aStoreFailureDuringTheImportIsNoReasonAndLeavesTheItemScanned', async () => {
        const world = await workerWorld();
        await reading(world);
        await seedLayer(world, LAYER);
        const { documents } = world.deps;
        let calls = 0;
        const failing: typeof documents = {
            ...documents,
            transaction: async (work) => {
                calls += 1;
                // The report's own transaction passes; the import's fails as a lost connection would.
                if (calls === 2) {
                    throw new Error('the store went away');
                }
                return documents.transaction(work);
            },
        };
        const deps = { ...world.deps, documents: failing };

        await expect(callAs({ ...world, deps }, archiveReportFunction, reportData())).rejects.toThrow();

        expect(await readItem(world)).toMatchObject({ state: 'scanned', archiveId: ARCHIVE });
    });
});
