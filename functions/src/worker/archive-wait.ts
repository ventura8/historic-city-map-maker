/**
 * Why an archive series waits for the computer that holds its scanned maps (2026-12-06/07: archive series handed back by the computer
 * that claimed them sat `archive-copy` for a day while the holder, the NUC, was paused for heat; another idle, signed-in computer of
 * the city could have run them, but nothing said the copy could not come, and the owner imported the archives again by hand).
 *
 * Any claim, and the holder's own `worker.archiveCopy`, looks at the series waiting for a copy: when the computer the archive's report
 * came from is off (not seen for `HOLDER_AWAY_SECONDS`), disconnected, being removed, or has been paused that long, the job says
 * `archive-holder` and names the computer (`waitHost`; Jobs: "Waiting for <computer> to come back to copy its files", with a button to
 * the Computers card). The holder's return, or its Resume, says `archive-copy` again, and the holder's next ask copies the series
 * to the bucket, from where any computer of the city that claims the job reads it (`archive-host.ts`).
 */
import {
    FIRESTORE_PATHS,
    archiveDocSchema,
    jobDocSchema,
    timestampToDate,
    workerDocSchema,
    type JobDoc,
    type JobWaitReason,
    type WorkerDoc,
} from '@hcm/shared';

import { omit } from '../api/objects.js';
import { IMAGERY_WRITER, stampOf } from '../imagery/records.js';
import type { Ports } from '../ports/index.js';
import { archiveOf, waitsForCopy } from './archive-host.js';
import { isWorkerPaused } from './pause-state.js';

export type ArchiveWaitDeps = Pick<Ports, 'documents' | 'log'>;

/** The analytics and log reason code of a series waiting for a computer that is away. */
const ARCHIVE_HOLDER_CODE = 'worker.archive_holder_away';

/** How long the holder must be unseen or paused before another computer is told to wait (a few minutes, past a heartbeat's gap). */
export const HOLDER_AWAY_SECONDS = 300;

/** How many waiting series one look at the queue reads. */
const WAITING_SCAN = 20;

/** The time a pause began, from its record (older pauses carry `pausedAt` only). */
function pausedSince(worker: WorkerDoc): Date | undefined {
    const since = worker.paused?.at ?? worker.pausedAt;
    return since === undefined ? undefined : timestampToDate(since);
}

/** True when the computer is gone for good (or going): disconnected or being removed. */
function gone(worker: WorkerDoc): boolean {
    return worker.revokedAt !== undefined || worker.removal !== undefined;
}

/** True when the computer is paused and has been for `HOLDER_AWAY_SECONDS`. */
function pausedLong(worker: WorkerDoc, now: Date): boolean {
    const since = isWorkerPaused(worker, now) ? pausedSince(worker) : undefined;
    return since !== undefined && since.getTime() < now.getTime() - HOLDER_AWAY_SECONDS * 1000;
}

/** True when the computer cannot copy now and has not for `HOLDER_AWAY_SECONDS`: not seen, disconnected, removed or paused. */
export function holderAway(worker: WorkerDoc | undefined, now: Date): boolean {
    if (worker === undefined || gone(worker)) {
        return true;
    }
    return timestampToDate(worker.lastSeenAt).getTime() < now.getTime() - HOLDER_AWAY_SECONDS * 1000 || pausedLong(worker, now);
}

/** The name the owner knows the computer by: its own name for it, else the computer's, else its id. */
export function holderName(worker: WorkerDoc | undefined, workerId: string): string {
    return worker?.name ?? worker?.host ?? workerId;
}

/** The job as it should say it waits: for the away holder (named), or for the copy again. */
function reworded(job: JobDoc, away: string | undefined, now: Date): JobDoc {
    const base = omit(job, ['waitHost']);
    const reason: JobWaitReason = away === undefined ? 'archive-copy' : 'archive-holder';
    return { ...base, waitReason: reason, ...(away === undefined ? {} : { waitHost: away }), ...stampOf(IMAGERY_WRITER, now) };
}

/** True when `job`, as read, already says what it should. */
function says(job: JobDoc, away: string | undefined): boolean {
    return away === undefined ? job.waitReason === 'archive-copy' : job.waitReason === 'archive-holder' && job.waitHost === away;
}

/** One job reworded in a transaction that finds it still queued and waiting for a copy; true when it changed. */
function reword(deps: ArchiveWaitDeps, at: { cityId: string; jobId: string }, away: string | undefined, now: Date): Promise<boolean> {
    const path = FIRESTORE_PATHS.job(at.cityId, at.jobId);
    return deps.documents.transaction(async (transaction) => {
        const job = await transaction.get(path, jobDocSchema);
        if (job?.status !== 'queued' || !waitsForCopy(job) || says(job, away)) {
            return false;
        }
        await transaction.set(path, jobDocSchema, reworded(job, away, now));
        return true;
    });
}

/** The name of the archive's holder when it is away, undefined when it is back; undefined too with no record of the archive. */
async function awayHolder(deps: ArchiveWaitDeps, cityId: string, archiveId: string, now: Date): Promise<string | undefined | null> {
    const archive = await deps.documents.get(FIRESTORE_PATHS.archive(cityId, archiveId), archiveDocSchema);
    if (archive === undefined) {
        return null;
    }
    const worker = await deps.documents.get(FIRESTORE_PATHS.worker(cityId, archive.workerId), workerDocSchema);
    return holderAway(worker, now) ? holderName(worker, archive.workerId) : undefined;
}

/** One waiting series looked at: reworded when its holder's state changed; true when it was. */
async function reviewJob(deps: ArchiveWaitDeps, cityId: string, found: { id: string; data: JobDoc }, now: Date): Promise<boolean> {
    const archiveId = found.data.status === 'queued' ? archiveOf(found.data) : undefined;
    const away = archiveId === undefined ? null : await awayHolder(deps, cityId, archiveId, now);
    return away !== null && reword(deps, { cityId, jobId: found.id }, away, now);
}

/**
 * Says on each queued series waiting for a copy whether its holder is away (`archive-holder`, with the computer's name) or back
 * (`archive-copy`); logged with the ids and the reason code. Leaves alone a series whose archive has no record.
 */
export async function reviewHolderWaits(deps: ArchiveWaitDeps, cityId: string, now: Date): Promise<void> {
    const waiting = await deps.documents.query(FIRESTORE_PATHS.jobs(cityId), jobDocSchema, {
        where: [['waitReason', 'in', ['archive-copy', 'archive-holder']]],
        limit: WAITING_SCAN,
    });
    const changed: string[] = [];
    for (const found of waiting.documents) {
        if (await reviewJob(deps, cityId, found, now)) {
            changed.push(found.id);
        }
    }
    if (changed.length > 0) {
        deps.log.info('archive series wait for the computer that holds their files, or no longer do', {
            ...{ cityId, jobIds: changed, count: changed.length, code: ARCHIVE_HOLDER_CODE },
        });
    }
}
