/**
 * Why an archive series waits for the computer that holds its files (`functions/src/worker/archive-wait.ts`, 2026-12-07): series handed
 * back by a computer sat `archive-copy` for a day while their holder was paused for heat; now a holder off or paused for more than a few
 * minutes is named on the series (`archive-holder`), and its return says `archive-copy` again so its next ask copies them.
 */
import { FIRESTORE_PATHS, archiveDocSchema, type JobDoc, type WorkerDoc } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { archiveCopyFunction } from '../../src/worker/archive-copy.js';
import { HOLDER_AWAY_SECONDS, holderAway, holderName } from '../../src/worker/archive-wait.js';
import { claimFunction } from '../../src/worker/claim.js';
import { ARCHIVE, archiveDoc } from '../imagery/archive-world.js';
import { readJob, seedJob } from '../imagery/world.js';
import {
    CITY,
    NOW,
    OTHER,
    OTHER_WORKER,
    WORKER,
    at,
    callAs,
    localJob,
    minutes,
    seedWorker,
    workerWorld,
    type WorkerWorld,
} from './world.js';

const PARAMS = {
    archiveId: ARCHIVE,
    seriesId: 's-0123456789ab',
    class: 'grid',
    sheets: 4,
    encoding: 'lineart',
    order: 0,
    referenceLayerIds: [],
};

function handedBack(overrides: Partial<JobDoc> = {}): JobDoc {
    return localJob({
        type: 'archive-series',
        params: PARAMS,
        localOnly: true,
        waitReason: 'archive-copy',
        archiveReturns: 1,
        ...overrides,
    });
}

/** The holder (`WORKER`, as `holder` says), the archive's record, and an idle computer (`OTHER_WORKER`) that claims. */
async function world(holder: Partial<WorkerDoc>, withArchive = true): Promise<WorkerWorld> {
    const made = await workerWorld();
    await seedWorker(made, WORKER, holder);
    await seedWorker(made, OTHER_WORKER, { uid: OTHER, updatedBy: OTHER });
    if (withArchive) {
        await made.deps.documents.set(FIRESTORE_PATHS.archive(CITY, ARCHIVE), archiveDocSchema, archiveDoc(1, { workerId: WORKER }));
    }
    return made;
}

const idleClaim = (made: WorkerWorld) => callAs(made, claimFunction, { workerId: OTHER_WORKER, archives: [] }, OTHER);

describe('series waiting for the computer that holds their files', () => {
    it('happyPath_aHolderPausedForHeatIsNamedOnTheSeries_andItsResumeSaysCopyAgain @S-A120-HAPPY-ARCHIVE-HOLDER-AWAY', async () => {
        const paused = { name: 'NUC', lastSeenAt: minutes(-1), pausedAt: minutes(-30), paused: { by: WORKER, at: minutes(-30) } };
        const made = await world(paused);
        await seedJob(made, 'ar-back', handedBack());

        await expect(idleClaim(made)).resolves.toEqual({ job: null });
        await expect(readJob(made, 'ar-back')).resolves.toMatchObject({ status: 'queued', waitReason: 'archive-holder', waitHost: 'NUC' });
        expect(JSON.stringify(made.deps.recording.records)).toContain('worker.archive_holder_away');

        // The holder resumes and asks for a series to share: it is back, the series says so and is the one it copies.
        await seedWorker(made, WORKER, { name: 'NUC', lastSeenAt: minutes(0) });
        const asked = await callAs(made, archiveCopyFunction, { workerId: WORKER, copy: { kind: 'wanted', archives: [ARCHIVE] } });
        expect(asked).toMatchObject({ copy: { jobId: 'ar-back' } });
        const back = await readJob(made, 'ar-back');
        expect(back).toMatchObject({ waitReason: 'archive-copy' });
        expect(back).not.toHaveProperty('waitHost');

        // Once copied, any computer takes it, and nothing of the wait stays.
        await callAs(made, archiveCopyFunction, { workerId: WORKER, jobId: 'ar-back', copy: { kind: 'done', bytes: 8 } });
        await expect(idleClaim(made)).resolves.toEqual({ job: { jobId: 'ar-back' } });
    });

    it('happyPath_aHolderNotSeenForAFewMinutesIsNamedByItsHostOrIdAndNotClaimedByTheOtherComputer @S-A120-HAPPY-ARCHIVE-HOLDER-AWAY', async () => {
        const made = await world({ host: 'nuc-01', lastSeenAt: minutes(-20) });
        await seedJob(made, 'ar-back', handedBack());

        await expect(idleClaim(made)).resolves.toEqual({ job: null });
        await expect(readJob(made, 'ar-back')).resolves.toMatchObject({ waitReason: 'archive-holder', waitHost: 'nuc-01' });
        expect(holderName(undefined, WORKER)).toBe(WORKER);
    });

    it('badPath_aHolderSeenAMinuteAgoOrPausedBriefly_keepsTheSeriesWaitingForItsCopy @S-A120-BAD-ARCHIVE-HOLDER-AWAY', async () => {
        const made = await world({ lastSeenAt: minutes(-1), pausedAt: minutes(-2), paused: { by: WORKER, at: minutes(-2) } });
        await seedJob(made, 'ar-back', handedBack());
        await seedJob(made, 'ar-nowhere', handedBack({ params: { ...PARAMS, archiveId: 'ar-unknown' } }));

        await idleClaim(made);

        await expect(readJob(made, 'ar-back')).resolves.toMatchObject({ waitReason: 'archive-copy' });
        await expect(readJob(made, 'ar-nowhere')).resolves.toMatchObject({ waitReason: 'archive-copy' });
        expect(HOLDER_AWAY_SECONDS).toBeGreaterThan(180);
    });

    it('badPath_aDisconnectedOrMissingHolderIsAway @S-A120-BAD-ARCHIVE-HOLDER-AWAY', () => {
        const worker = {
            uid: OTHER,
            version: '1',
            startedAt: at(NOW),
            lastSeenAt: at(NOW),
            state: 'idle',
            updatedBy: OTHER,
            updatedAt: at(NOW),
        } as WorkerDoc;
        const now = new Date(NOW);

        expect(holderAway(undefined, now)).toBe(true);
        expect(holderAway({ ...worker, revokedAt: at(NOW) }, now)).toBe(true);
        expect(holderAway(worker, now)).toBe(false);
        expect(holderAway({ ...worker, pausedAt: minutes(-6) }, now)).toBe(true);
        expect(holderName({ ...worker, name: 'PC', host: 'pc-1' }, WORKER)).toBe('PC');
    });
});
