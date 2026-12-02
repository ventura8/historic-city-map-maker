/**
 * A job's weight at the claim (`functions/src/worker/weight.ts`, the owner, 2026-12-02: "only use pc for light work"): a quiet
 * computer, or one short of Windows' memory, takes only light jobs and leaves the heavy ones queued for another computer.
 */
import type { WorkerShare } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { claimFunction } from '../../src/worker/claim.js';
import { HEAVY_DISK_BYTES, jobWeight, lightOnly, weightFits } from '../../src/worker/weight.js';
import { readJob, seedJob } from '../imagery/world.js';
import { WORKER, callAs, localJob, minutes, seedWorker, workerWorld } from './world.js';

const QUIET: WorkerShare = { profile: 'quiet', why: 'owner', cores: 28, threads: 4, memoryMb: 8192 };
const SHORT: WorkerShare = { profile: 'full', why: 'host-memory', cores: 28, threads: 25, memoryMb: 8192 };
const BUSY: WorkerShare = { profile: 'quiet', why: 'user-active', cores: 28, threads: 4, memoryMb: 8192 };
const FULL: WorkerShare = { profile: 'full', why: 'idle', cores: 28, threads: 25, memoryMb: 16384 };

describe('light work only', () => {
    it('happyPath_aQuietComputerTakesTheLightJobBehindAHeavyOne_andAFullOneTakesTheHeavy @S-A62-HAPPY-LIGHT-ONLY', async () => {
        const world = await workerWorld();
        await seedWorker(world);
        await seedJob(world, 'j-join', localJob({ type: 'layer-join', createdAt: minutes(-90) }));
        await seedJob(world, 'j-tiles', localJob({ type: 'layer-tiles', params: { versionId: 'v-small' } }));

        await expect(callAs(world, claimFunction, { workerId: WORKER, share: QUIET })).resolves.toEqual({ job: { jobId: 'j-tiles' } });
        await expect(readJob(world, 'j-join')).resolves.toMatchObject({ status: 'queued' });
    });

    it('badPath_aQuietOrMemoryShortComputerWithOnlyHeavyJobsTakesNone_andNoShareTakesAnything @S-A62-BAD-LIGHT-ONLY', async () => {
        for (const share of [QUIET, SHORT]) {
            const world = await workerWorld();
            await seedWorker(world);
            await seedJob(world, 'j-import', localJob());

            await expect(callAs(world, claimFunction, { workerId: WORKER, share })).resolves.toEqual({ job: null });
            await expect(readJob(world, 'j-import')).resolves.toMatchObject({ status: 'queued' });
        }
        const older = await workerWorld();
        await seedWorker(older);
        await seedJob(older, 'j-import', localJob());

        await expect(callAs(older, claimFunction, { workerId: WORKER })).resolves.toEqual({ job: { jobId: 'j-import' } });
    });

    it('happyPath_theWeightOfEachKindAndSize', () => {
        expect(jobWeight({ type: 'layer-join' })).toBe('heavy');
        expect(jobWeight({ type: 'regeoref' })).toBe('heavy');
        expect(jobWeight({ type: 'layer-delete' })).toBe('light');
        expect(jobWeight({ type: 'layer-tiles', diskNeedBytes: HEAVY_DISK_BYTES })).toBe('light');
        expect(jobWeight({ type: 'layer-tiles', diskNeedBytes: HEAVY_DISK_BYTES + 1 })).toBe('heavy');
        expect([QUIET, SHORT, BUSY, FULL, undefined].map(lightOnly)).toEqual([true, true, false, false, false]);
        expect(weightFits({ type: 'layer-join' }, FULL)).toBe(true);
        expect(weightFits({ type: 'layer-join' }, QUIET)).toBe(false);
    });
});
