/**
 * A job's recorded disk need at the claim (`functions/src/worker/room.ts`, 2026-12-02, join jn-mx0y3mkc): a computer whose free disk
 * is below the job's `diskNeedBytes` plus the margin leaves it to another computer and its document says which and how much
 * (`roomShort`); one with room takes it, and the next claim clears what the last one said.
 */
import { describe, expect, it } from 'vitest';

import { claimFunction } from '../../src/worker/claim.js';
import { DISK_NEED_MARGIN_BYTES, recordShort, roomFor, shortOf } from '../../src/worker/room.js';
import { readJob, seedJob } from '../imagery/world.js';
import { CITY, NOW, WORKER, at, callAs, localJob, minutes, readWorker, seedWorker, workerWorld, type WorkerWorld } from './world.js';

const GB = 1_000_000_000;
const NEED = 17 * GB;
const SMALL = { workBytes: 2 * GB, freeBytes: 16 * GB, floorBytes: 15 * GB };
const ROOMY = { workBytes: 2 * GB, freeBytes: 40 * GB, floorBytes: 15 * GB };

function claim(world: WorkerWorld, disk: typeof SMALL) {
    return callAs(world, claimFunction, { workerId: WORKER, disk });
}

describe('room before a claim', () => {
    it('happyPath_aComputerWithRoomTakesTheJobItsNeedSaid_andClearsAnEarlierShort @S-A62-HAPPY-ROOM-CLAIM', async () => {
        const world = await workerWorld();
        await seedWorker(world, WORKER, { roomShort: { jobId: 'j-big', needBytes: NEED, freeBytes: SMALL.freeBytes, at: at(NOW) } });
        await seedJob(world, 'j-big', localJob({ diskNeedBytes: NEED }));

        await expect(claim(world, ROOMY)).resolves.toEqual({ job: { jobId: 'j-big' } });

        await expect(readJob(world, 'j-big')).resolves.toMatchObject({ status: 'starting' });
        await expect(readWorker(world)).resolves.not.toHaveProperty('roomShort');
    });

    it('badPath_aDiskTooSmallForTheJobLeavesItQueued_andSaysWhy @S-A62-BAD-ROOM-SHORT', async () => {
        const world = await workerWorld();
        await seedWorker(world);
        await seedJob(world, 'j-big', localJob({ diskNeedBytes: NEED }));

        await expect(claim(world, SMALL)).resolves.toEqual({ job: null });

        await expect(readJob(world, 'j-big')).resolves.toMatchObject({ status: 'queued' });
        await expect(readWorker(world)).resolves.toMatchObject({
            state: 'idle',
            roomShort: { jobId: 'j-big', needBytes: NEED, freeBytes: SMALL.freeBytes, at: at(NOW) },
        });
    });

    it('badPath_aSmallDiskStillTakesAJobWithNoRecordedNeed_behindTheBigOne', async () => {
        const world = await workerWorld();
        await seedWorker(world);
        await seedJob(world, 'j-big', localJob({ diskNeedBytes: NEED }));
        await seedJob(world, 'j-small', localJob({ createdAt: minutes(-30) }));

        await expect(claim(world, SMALL)).resolves.toEqual({ job: { jobId: 'j-small' } });
        await expect(readJob(world, 'j-big')).resolves.toMatchObject({ status: 'queued' });
    });
});

describe('roomFor and shortOf', () => {
    it('happyPath_theMarginCounts_andAnOlderWorkerWithNoDiskTakesAnything', () => {
        expect(roomFor({ diskNeedBytes: NEED }, { ...ROOMY, freeBytes: NEED + DISK_NEED_MARGIN_BYTES })).toBe(true);
        expect(roomFor({ diskNeedBytes: NEED }, { ...ROOMY, freeBytes: NEED + DISK_NEED_MARGIN_BYTES - 1 })).toBe(false);
        expect(roomFor({ diskNeedBytes: NEED }, undefined)).toBe(true);
        expect(roomFor({}, SMALL)).toBe(true);
    });

    it('badPath_noDiskSaid_meansNoShort', () => {
        const jobs = [{ id: 'j-big', data: localJob({ diskNeedBytes: NEED }) }];
        expect(shortOf(jobs, undefined)).toBeUndefined();
        expect(shortOf(jobs, ROOMY)).toBeUndefined();
        expect(shortOf(jobs, SMALL)).toEqual({ jobId: 'j-big', needBytes: NEED, freeBytes: SMALL.freeBytes });
    });

    it('badPath_aShortForAWorkerWithNoDocumentWritesNothing', async () => {
        const world = await workerWorld();
        const short = { jobId: 'j-big', needBytes: NEED, freeBytes: SMALL.freeBytes };

        await recordShort(world.deps, { cityId: CITY, workerId: WORKER, uid: 'u-worker' }, short, new Date(NOW));

        await expect(readWorker(world)).resolves.toBeUndefined();
    });
});
