/**
 * Why a heavy job waits when every computer is on the owner's Quiet (`functions/src/worker/quiet-wait.ts`, 2026-12-03: 15 heavy jobs
 * sat `queued` with `waitReason: worker` for a day while every computer was on Quiet): the claim of a quiet computer that left heavy
 * jobs says `heavy-quiet` when no live computer of the city takes heavy work, and `worker` again once one does.
 */
import type { WorkerShare } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { claimFunction } from '../../src/worker/claim.js';
import { HEAVY_QUIET_CODE, markQuietWait, ownerQuiet } from '../../src/worker/quiet-wait.js';
import { readJob, seedJob } from '../imagery/world.js';
import { CITY, NOW, OTHER_WORKER, WORKER, at, callAs, localJob, minutes, seedWorker, workerWorld } from './world.js';

const QUIET: WorkerShare = { profile: 'quiet', why: 'owner', cores: 28, threads: 4, memoryMb: 8192 };
const FULL: WorkerShare = { profile: 'full', why: 'idle', cores: 28, threads: 25, memoryMb: 16384 };
const SHORT: WorkerShare = { profile: 'full', why: 'host-memory', cores: 28, threads: 25, memoryMb: 8192 };

function quietClaim(world: Awaited<ReturnType<typeof workerWorld>>) {
    return callAs(world, claimFunction, { workerId: WORKER, share: QUIET });
}

describe('heavy jobs on Quiet', () => {
    it('happyPath_everyLiveComputerOnQuiet_theHeavyJobSaysSo_andTheLightOneIsTaken @S-A62-HAPPY-HEAVY-QUIET', async () => {
        const world = await workerWorld();
        await seedWorker(world);
        await seedWorker(world, OTHER_WORKER, { share: QUIET });
        // A computer not seen for an hour does not count.
        await seedWorker(world, 'w-1111111111111111', { share: FULL, lastSeenAt: minutes(-60) });
        await seedJob(world, 'j-join', localJob({ type: 'layer-join', createdAt: minutes(-90) }));
        await seedJob(world, 'j-import', localJob({ createdAt: minutes(-80) }));

        await expect(quietClaim(world)).resolves.toEqual({ job: null });

        await expect(readJob(world, 'j-join')).resolves.toMatchObject({ status: 'queued', waitReason: 'heavy-quiet' });
        await expect(readJob(world, 'j-import')).resolves.toMatchObject({ status: 'queued', waitReason: 'heavy-quiet' });
        expect(JSON.stringify(world.deps.recording.records)).toContain(HEAVY_QUIET_CODE);

        // Switched to Auto: the computer takes the heavy job, and its wait reason goes with the claim.
        await expect(callAs(world, claimFunction, { workerId: WORKER, share: FULL })).resolves.toEqual({ job: { jobId: 'j-join' } });
        await expect(readJob(world, 'j-join')).resolves.not.toHaveProperty('waitReason');
    });

    it('badPath_aLiveComputerTakesHeavyWork_theJobWaitsForAComputer_andAnEarlierQuietIsCleared @S-A62-BAD-HEAVY-QUIET-OTHER', async () => {
        const world = await workerWorld();
        await seedWorker(world);
        await seedWorker(world, OTHER_WORKER, { share: SHORT, lastSeenAt: at(NOW) });
        await seedWorker(world, 'w-1111111111111111', { share: FULL, lastSeenAt: at(NOW) });
        await seedJob(world, 'j-join', localJob({ type: 'layer-join', waitReason: 'heavy-quiet' }));
        await seedJob(world, 'j-parts', localJob({ type: 'layer-join', waitReason: 'parts', createdAt: minutes(-90) }));

        await expect(quietClaim(world)).resolves.toEqual({ job: null });

        await expect(readJob(world, 'j-join')).resolves.toMatchObject({ status: 'queued', waitReason: 'worker' });
        await expect(readJob(world, 'j-parts')).resolves.toMatchObject({ waitReason: 'parts' });
    });

    it('badPath_noHeavyJobLeft_orAPausedComputer_changesNothing', async () => {
        const world = await workerWorld();
        await seedWorker(world, WORKER, { share: QUIET });
        await seedWorker(world, OTHER_WORKER, { share: FULL, paused: { by: 'u-admin', at: minutes(-5) } });
        await seedJob(world, 'j-join', localJob({ type: 'layer-join' }));
        const call = { cityId: CITY, workerId: WORKER };

        await markQuietWait(world.deps, call, [], new Date(NOW));
        await expect(readJob(world, 'j-join')).resolves.toMatchObject({ waitReason: 'worker' });

        const job = localJob({ type: 'layer-join' });
        await markQuietWait(world.deps, call, [{ id: 'j-join', data: job }], new Date(NOW));
        await expect(readJob(world, 'j-join')).resolves.toMatchObject({ waitReason: 'heavy-quiet' });
        // Said again: nothing to change, nothing logged twice.
        await markQuietWait(world.deps, call, [{ id: 'j-join', data: job }], new Date(NOW));
        await markQuietWait(world.deps, call, [{ id: 'j-gone', data: job }], new Date(NOW));
        await expect(readJob(world, 'j-join')).resolves.toMatchObject({ waitReason: 'heavy-quiet' });
    });

    it('badPath_noLiveComputer_leavesTheJobWaitingForAComputer', async () => {
        const world = await workerWorld();
        await seedWorker(world, WORKER, { share: QUIET, lastSeenAt: minutes(-60) });
        await seedJob(world, 'j-join', localJob({ type: 'layer-join', waitReason: 'heavy-quiet' }));
        const job = localJob({ type: 'layer-join', waitReason: 'heavy-quiet' });

        await markQuietWait(world.deps, { cityId: CITY, workerId: WORKER }, [{ id: 'j-join', data: job }], new Date(NOW));

        await expect(readJob(world, 'j-join')).resolves.toMatchObject({ waitReason: 'worker' });
        expect([QUIET, FULL, SHORT, undefined].map(ownerQuiet)).toEqual([true, false, false, false]);
    });
});
