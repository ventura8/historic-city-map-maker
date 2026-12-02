/**
 * M20 §24 (`functions/src/worker/step-sheets.ts`): a run lists and reads the sheets of its own version and of the version it renders
 * them from (`params.sheetsFrom`), and writes its own sheets alone, stamped and checked; any other sheet is off its allow-list.
 */
import { FIRESTORE_PATHS, WORKER_DELETE_FIELD, versionSheetDocSchema, type CallableResponse, type JobDoc } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { stepFunction } from '../../src/worker/step.js';
import { failureOf } from '../admin/world.js';
import { CITY, JOB, WORKER, at, callAs, NOW, seedHeld, workerWorld, type WorkerWorld } from './world.js';

const FROM = 'ar-mwqyrtp8-bucuresti-harta-1969';
const SHEET = { index: 7, name: 'Atlas/pag-008.tif', box: { x: 0, y: 0, width: 400, height: 600 } };

type StepAnswer = CallableResponse<'worker.step'>;

function step(world: WorkerWorld, request: Record<string, unknown>): Promise<StepAnswer> {
    return callAs<StepAnswer>(world, stepFunction, { workerId: WORKER, jobId: JOB, request });
}

async function held(params: Record<string, unknown> = { basedOn: FROM, sheetsFrom: FROM }): Promise<WorkerWorld> {
    const world = await workerWorld();
    const job: Partial<JobDoc> = { type: 'regeoref', params };
    await seedHeld(world, job, {});
    const stamp = { updatedBy: 'u-admin', updatedAt: at(NOW) };
    await world.deps.documents.set(FIRESTORE_PATHS.versionSheet(CITY, FROM, 's0007'), versionSheetDocSchema, {
        ...SHEET,
        excluded: true,
        ...stamp,
    });
    await world.deps.documents.set(FIRESTORE_PATHS.versionSheet(CITY, FROM, 's0003'), versionSheetDocSchema, {
        ...SHEET,
        index: 3,
        ...stamp,
    });
    return world;
}

function codeOf(promise: Promise<unknown>): Promise<unknown> {
    return failureOf(promise).then((failure) => (failure.details as { code?: unknown } | undefined)?.code);
}

describe('worker.step and a series sheet by sheet (M20 §24)', () => {
    it('happyPath_aRunReadsTheSheetsItRendersFromAndWritesItsOwn @S-A240-HAPPY-APPLY-SHEETS', async () => {
        const world = await held();
        const from = FIRESTORE_PATHS.versionSheets(CITY, FROM);

        await expect(step(world, { op: 'list', collection: from })).resolves.toEqual({ ids: ['s0003', 's0007'] });
        await expect(step(world, { op: 'get', path: `${from}/s0007` })).resolves.toMatchObject({ data: { excluded: true } });
        const own = FIRESTORE_PATHS.versionSheet(CITY, JOB, 's0007');
        await expect(step(world, { op: 'create', path: own, data: { ...SHEET, wholeMapErrorM: 94 } })).resolves.toEqual({ created: true });
        const written = await world.deps.documents.get(own, versionSheetDocSchema);
        expect(written).toMatchObject({ wholeMapErrorM: 94, updatedBy: 'system:pipeline' });
        await expect(step(world, { op: 'list', collection: FIRESTORE_PATHS.versionSheets(CITY, JOB) })).resolves.toEqual({
            ids: ['s0007'],
        });
    });

    it('badPath_anotherVersionsSheetsAndABadSheetAreRefused @S-A240-BAD-EXCLUDE-ALL', async () => {
        const world = await held({ basedOn: FROM });
        const from = FIRESTORE_PATHS.versionSheets(CITY, FROM);

        expect(await codeOf(step(world, { op: 'list', collection: from }))).toBe('apiError.worker.refused');
        expect(await codeOf(step(world, { op: 'get', path: `${from}/s0007` }))).toBe('apiError.worker.refused');
        expect(await codeOf(step(world, { op: 'create', path: `${from}/s0007`, data: SHEET }))).toBe('apiError.worker.refused');
        const own = FIRESTORE_PATHS.versionSheet(CITY, JOB, 's0007');
        expect(await codeOf(step(world, { op: 'create', path: own, data: { ...SHEET, box: { x: 0 } } }))).toBe('apiError.invalidRequest');
        expect(await codeOf(step(world, { op: 'create', path: own, data: { ...SHEET, box: { [WORKER_DELETE_FIELD]: true } } }))).toBe(
            'apiError.invalidRequest',
        );
    });
});
