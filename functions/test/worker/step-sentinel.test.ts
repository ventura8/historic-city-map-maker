import { FIRESTORE_PATHS, type LayerVersionDoc } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { stepFunction } from '../../src/worker/step.js';
import { failureOf } from '../admin/world.js';
import { readVersion } from '../imagery/world.js';
import { CITY, JOB, WORKER, callAs, seedHeld, workerWorld, type WorkerWorld } from './world.js';

const PATH = FIRESTORE_PATHS.layerVersion(CITY, JOB);
const LABEL = { ro: 'Sentinel-2, 2020', en: 'Sentinel-2, 2020' };
const DATED = {
    date: '2020-07-12',
    layerId: 'sentinel-2-2020-07-12',
    label: { ro: 'Sentinel-2, 2020-07-12', en: 'Sentinel-2, 2020-07-12' },
};

async function worldWith(overrides: Partial<LayerVersionDoc> = {}): Promise<WorkerWorld> {
    const world = await workerWorld();
    await seedHeld(
        world,
        { type: 'sentinel-import', params: { year: 2020 } },
        { origin: 'sentinel', year: 2020, date: undefined, layerId: 'sentinel-2-2020', label: LABEL, ...overrides },
    );
    return world;
}

function update(world: WorkerWorld, fields: Record<string, unknown>) {
    return callAs(world, stepFunction, { workerId: WORKER, jobId: JOB, request: { op: 'update', path: PATH, fields } });
}

describe('worker Sentinel acquisition identity', () => {
    it('happyPath_recordsAnAcquisitionAndAllowsLaterProgressForThatDate', async () => {
        const world = await worldWith();
        expect(await update(world, { state: 'processing' })).toEqual({ ok: true });
        expect(await update(world, DATED)).toEqual({ ok: true });
        expect(await update(world, { state: 'processing' })).toEqual({ ok: true });
        expect(await readVersion(world, JOB)).toMatchObject({ ...DATED, state: 'processing' });
    });

    it.each([
        { ...DATED, date: '2021-07-12' },
        { ...DATED, layerId: 'another-layer' },
        { ...DATED, label: { ro: 'Another title', en: 'Another title' } },
    ])('badPath_refusesAnIdentityThatDoesNotMatchTheRequestedYear', async (fields) => {
        const world = await worldWith();
        expect(await failureOf(update(world, fields))).toMatchObject({ details: { code: 'apiError.worker.refused' } });
        expect(await readVersion(world, JOB)).toMatchObject({ layerId: 'sentinel-2-2020', label: LABEL });
    });

    it('badPath_cannotChangeAnAlreadyRecordedAcquisition', async () => {
        const world = await worldWith(DATED);
        const changed = {
            date: '2020-08-01',
            layerId: 'sentinel-2-2020-08-01',
            label: { ro: 'Sentinel-2, 2020-08-01', en: 'Sentinel-2, 2020-08-01' },
        };
        expect(await failureOf(update(world, changed))).toMatchObject({ details: { code: 'apiError.worker.refused' } });
        expect(await readVersion(world, JOB)).toMatchObject(DATED);
    });
});
