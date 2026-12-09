/**
 * M20 §23 (`docs/research/M20-import-local.md` §23), the worker's side on the server: a `claimLocal` hello claims the oldest queued
 * replacement of its computer; `worker.localImportFailed` ends an item the worker refused; `worker.archiveReport` with the item's
 * id marks it `scanned`. Only the worker that claimed an item moves it.
 */
import { FIRESTORE_PATHS, localImportDocSchema, type LocalImportDoc } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { archiveReportFunction } from '../../src/worker/archive-report.js';
import { helloFunction } from '../../src/worker/hello.js';
import { localImportFailedFunction } from '../../src/worker/local-import.js';
import { failureOf } from '../admin/world.js';
import { adminCall } from '../publish/fakes.js';
import { ARCHIVE, archiveDoc } from '../imagery/archive-world.js';
import { CITY, NOW, OTHER_WORKER, WORKER, at, callAs, minutes, seedWorker, workerWorld, type WorkerWorld } from './world.js';

const ITEM = 'li-mwzz0000-plan-1911';
const PATH = '/home/owner/Downloads/plan-1911.tif';

function item(overrides: Partial<LocalImportDoc> = {}): LocalImportDoc {
    return {
        layerId: 'plan-1911',
        path: PATH,
        state: 'queued',
        createdBy: 'u-admin',
        createdAt: minutes(-10),
        updatedBy: 'u-admin',
        updatedAt: minutes(-10),
        ...overrides,
    };
}

async function seedItem(world: WorkerWorld, id: string, overrides: Partial<LocalImportDoc> = {}): Promise<void> {
    await world.deps.documents.set(FIRESTORE_PATHS.localImport(CITY, id), localImportDocSchema, item(overrides));
}

function readItem(world: WorkerWorld, id = ITEM): Promise<LocalImportDoc | undefined> {
    return world.deps.documents.get(FIRESTORE_PATHS.localImport(CITY, id), localImportDocSchema);
}

function hello(world: WorkerWorld, host?: string, workerId = WORKER) {
    return callAs(world, helloFunction, {
        workerId,
        version: '1.0.0',
        claimLocal: true,
        ...(host === undefined ? {} : { host: { name: host } }),
    });
}

function report(world: WorkerWorld, extra: Readonly<Record<string, unknown>> = {}) {
    const { series, skipped } = archiveDoc(1);
    return callAs(world, archiveReportFunction, {
        workerId: WORKER,
        archiveId: ARCHIVE,
        name: 'plan-1911.tif',
        source: 'folder',
        fileCount: 1,
        bytes: 10,
        series,
        skipped,
        issues: [],
        ...extra,
    });
}

describe('worker.hello claimLocal', () => {
    it('only the archive holder with append support claims additions', async () => {
        const world = await workerWorld();
        const originals = { versionId: 'v-original', workerId: WORKER, archiveId: ARCHIVE, seriesId: 's-000000000001' };
        await seedItem(world, ITEM, { originals });
        expect((await hello(world)).localImport).toBeUndefined();
        const claim = { version: '1.0.0', claimLocal: true, appendSheets: true };
        await seedWorker(world, OTHER_WORKER);
        expect((await callAs(world, helloFunction, { ...claim, workerId: OTHER_WORKER })).localImport).toBeUndefined();
        expect((await callAs(world, helloFunction, { ...claim, workerId: WORKER })).localImport).toMatchObject({ originals });
    });

    it('happyPath_theOldestItemOfThisComputerIsClaimedAndMarkedReading @S-A236-HAPPY-CLAIM', async () => {
        const world = await workerWorld();
        await seedItem(world, 'li-b-newer', { createdAt: minutes(-1) });
        await seedItem(world, ITEM, { machine: 'nuc' });
        await seedItem(world, 'li-c-other-pc', { machine: 'w5090', createdAt: minutes(-30) });

        const answer = await hello(world, 'NUC');

        expect(answer.localImport).toEqual({ id: ITEM, layerId: 'plan-1911', path: PATH });
        expect(await readItem(world)).toMatchObject({ state: 'reading', workerId: WORKER });
        expect(await readItem(world, 'li-c-other-pc')).toMatchObject({ state: 'queued' });
    });

    it('badPath_anItemAnotherWorkerTookBetweenTheLookAndTheClaimIsSkipped', async () => {
        const world = await workerWorld();
        await seedItem(world, ITEM);
        await seedItem(world, 'li-b-second', { createdAt: minutes(-10) });
        const { documents } = world.deps;
        let calls = 0;
        // Another worker claims the oldest item after this one's query and before its transaction (Firestore would retry the
        // transaction and find it taken; the fake store runs it after the other's write).
        const racing: typeof documents = {
            ...documents,
            transaction: async (work) => {
                calls += 1;
                // The hello's own write of the worker comes first; the second transaction is the first claim.
                if (calls === 2) {
                    await seedItem(world, 'li-b-second', { state: 'reading', workerId: OTHER_WORKER, createdAt: minutes(-10) });
                }
                return documents.transaction(work);
            },
        };

        const answer = await helloFunction(() => ({ ...world.deps, documents: racing })).run(
            adminCall({ cityId: CITY, workerId: WORKER, version: '1.0.0', claimLocal: true }),
        );

        expect(answer.localImport?.id).toBe(ITEM);
        expect(await readItem(world, 'li-b-second')).toMatchObject({ workerId: OTHER_WORKER });
    });

    it('happyPath_aWorkerThatRestartedWhileReadingGetsItsOwnItemAgain', async () => {
        const world = await workerWorld();
        await seedItem(world, ITEM, { state: 'reading', workerId: WORKER });

        await expect(hello(world)).resolves.toMatchObject({ localImport: { id: ITEM } });
    });

    it('badPath_anotherComputersItemOrOneAnotherWorkerReadsIsNotClaimed @S-A236-BAD-CLAIM-OTHER', async () => {
        const world = await workerWorld();
        await seedItem(world, ITEM, { machine: 'w5090' });
        await seedItem(world, 'li-b-taken', { state: 'reading', workerId: OTHER_WORKER });
        await seedItem(world, 'li-c-done', { state: 'failed', reason: 'missing' });

        await expect(hello(world, 'nuc')).resolves.not.toHaveProperty('localImport');
        await expect(hello(world)).resolves.not.toHaveProperty('localImport');
        expect(await readItem(world)).toMatchObject({ state: 'queued' });
    });

    it('badPath_aComputerTheOwnerPausedClaimsNothing @S-A236-BAD-CLAIM-PAUSED', async () => {
        const world = await workerWorld();
        await seedWorker(world, WORKER, { paused: { by: 'u-owner', at: minutes(-5) } });
        await seedItem(world, ITEM);

        await expect(hello(world, 'nuc')).resolves.not.toHaveProperty('localImport');
        expect(await readItem(world)).toMatchObject({ state: 'queued' });
    });

    it('badPath_aHelloThatDoesNotAskClaimsNothing', async () => {
        const world = await workerWorld();
        await seedItem(world, ITEM);

        await expect(callAs(world, helloFunction, { workerId: WORKER, version: '1.0.0' })).resolves.not.toHaveProperty('localImport');
        expect(await readItem(world)).toMatchObject({ state: 'queued' });
    });
});

describe('worker.localImportFailed', () => {
    it('badPath_aRefusedPathEndsTheItemFailedWithItsReason @S-A236-BAD-WORKER-REFUSED', async () => {
        const world = await workerWorld();
        await seedWorker(world);
        await seedItem(world, ITEM, { state: 'reading', workerId: WORKER });

        await expect(
            callAs(world, localImportFailedFunction, { workerId: WORKER, itemId: ITEM, reason: 'outside-folders' }),
        ).resolves.toEqual({
            itemId: ITEM,
        });
        expect(await readItem(world)).toMatchObject({ state: 'failed', reason: 'outside-folders', updatedAt: at(NOW) });
    });

    it('happyPath_anItemWhoseImportBrokeAfterItsReportMayStillBeFailed', async () => {
        const world = await workerWorld();
        await seedWorker(world);
        await seedItem(world, ITEM, { state: 'scanned', workerId: WORKER, archiveId: ARCHIVE });

        await callAs(world, localImportFailedFunction, { workerId: WORKER, itemId: ITEM, reason: 'scan-failed' });

        expect(await readItem(world)).toMatchObject({ state: 'failed', reason: 'scan-failed', archiveId: ARCHIVE });
    });

    it('badPath_onlyTheWorkerReadingTheItemMayFailIt', async () => {
        const world = await workerWorld();
        await seedWorker(world);
        await seedItem(world, ITEM, { state: 'reading', workerId: OTHER_WORKER });
        const fail = (itemId: string, reason = 'missing') => callAs(world, localImportFailedFunction, { workerId: WORKER, itemId, reason });

        await expect(failureOf(fail(ITEM))).resolves.toMatchObject({ details: { code: 'apiError.worker.notHolder' } });
        await expect(failureOf(fail('li-mwzz0000-gone'))).resolves.toMatchObject({ details: { code: 'apiError.notFound' } });
        await expect(failureOf(fail(ITEM, 'no-series'))).resolves.toMatchObject({ code: 'invalid-argument' });
        expect(await readItem(world)).toMatchObject({ state: 'reading' });
    });
});

describe('worker.archiveReport for a local replacement', () => {
    it('happyPath_theReportNamesItsItemWhichKeepsItsArchive', async () => {
        const world = await workerWorld();
        await seedWorker(world);
        await seedItem(world, ITEM, { state: 'reading', workerId: WORKER });

        await expect(report(world, { localImportId: ITEM })).resolves.toEqual({ archiveId: ARCHIVE, series: 1 });

        // No layer to replace in this world: the item keeps its archive and fails `layer-missing` (local-report.test.ts imports one).
        expect(await readItem(world)).toMatchObject({ state: 'failed', reason: 'layer-missing', archiveId: ARCHIVE });
    });

    it('badPath_aReportForAnItemThisWorkerDoesNotReadWritesNothing', async () => {
        const world = await workerWorld();
        await seedWorker(world);
        await seedItem(world, ITEM, { state: 'queued' });

        await expect(failureOf(report(world, { localImportId: ITEM }))).resolves.toMatchObject({
            details: { code: 'apiError.worker.notHolder' },
        });
        expect(await readItem(world)).toMatchObject({ state: 'queued' });
    });
});
