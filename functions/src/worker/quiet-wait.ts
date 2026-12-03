/**
 * Why a heavy job waits when the owner set every computer to Quiet (2026-12-03: 15 heavy jobs sat `queued` with `waitReason: worker`
 * for a day while every paired computer reported `profile: 'quiet', why: 'owner'`, and nothing said why).
 *
 * A claim from a computer on the owner's Quiet that left heavy jobs (`weight.ts`) looks at the city's live computers (seen within
 * `WORKER_FRESH_SECONDS`, not paused): when each is on the owner's Quiet, the heavy jobs waiting for a computer say `heavy-quiet`
 * (Jobs then says "all your computers are on Quiet" with a button to the Computers card); when one is not, they say `worker` again.
 */
import {
    FIRESTORE_PATHS,
    WORKER_FRESH_SECONDS,
    jobDocSchema,
    timestampToDate,
    workerDocSchema,
    type JobDoc,
    type JobWaitReason,
    type WorkerDoc,
    type WorkerShare,
} from '@hcm/shared';

import { IMAGERY_WRITER, stampOf } from '../imagery/records.js';
import type { Ports } from '../ports/index.js';
import { isWorkerPaused } from './pause-state.js';
import { jobWeight } from './weight.js';

export type QuietWaitDeps = Pick<Ports, 'documents' | 'log'>;

/** The analytics and log reason code of a heavy job held back by the owner's Quiet on every computer. */
export const HEAVY_QUIET_CODE = 'worker.heavy_quiet';

/** The two reasons this module moves a heavy job between. */
const SWAPPED: ReadonlySet<JobWaitReason | undefined> = new Set<JobWaitReason | undefined>(['worker', 'heavy-quiet']);

/** True when the owner set this computer to Quiet (not Auto's own quiet, not Windows' memory). */
export function ownerQuiet(share: WorkerShare | undefined): boolean {
    return share?.profile === 'quiet' && share.why === 'owner';
}

/** A computer that would claim now: seen within `WORKER_FRESH_SECONDS` and not paused. */
function live(worker: WorkerDoc, now: Date): boolean {
    return !isWorkerPaused(worker, now) && timestampToDate(worker.lastSeenAt).getTime() + WORKER_FRESH_SECONDS * 1000 > now.getTime();
}

/** True when every live computer of the city is on the owner's Quiet (and at least one is live). */
async function allQuiet(deps: QuietWaitDeps, cityId: string, now: Date): Promise<boolean> {
    const workers = await deps.documents.query(FIRESTORE_PATHS.workers(cityId), workerDocSchema, {});
    const lively = workers.documents.filter((worker) => live(worker.data, now));
    return lively.length > 0 && lively.every((worker) => ownerQuiet(worker.data.share));
}

/** Sets the job's wait reason to `reason` in one transaction that finds it still waiting heavy and queued; true when it changed. */
function reword(
    deps: QuietWaitDeps,
    at: { readonly cityId: string; readonly jobId: string },
    reason: JobWaitReason,
    now: Date,
): Promise<boolean> {
    const path = FIRESTORE_PATHS.job(at.cityId, at.jobId);
    return deps.documents.transaction(async (transaction) => {
        const job = await transaction.get(path, jobDocSchema);
        if (job?.status !== 'queued' || !SWAPPED.has(job.waitReason) || job.waitReason === reason) {
            return false;
        }
        await transaction.set(path, jobDocSchema, { ...job, waitReason: reason, ...stampOf(IMAGERY_WRITER, now) });
        return true;
    });
}

/**
 * After a claim of a computer on the owner's Quiet that took no job: the heavy jobs it left (`passed`, each one it would have taken
 * but for its weight) say `heavy-quiet` while every live computer is on Quiet, else `worker`; logged with the ids and the count.
 */
export async function markQuietWait(
    deps: QuietWaitDeps,
    call: { readonly cityId: string; readonly workerId: string },
    passed: readonly { readonly id: string; readonly data: JobDoc }[],
    now: Date,
): Promise<void> {
    const heavy = passed.filter((job) => jobWeight(job.data) === 'heavy' && SWAPPED.has(job.data.waitReason));
    if (heavy.length === 0) {
        return;
    }
    const reason: JobWaitReason = (await allQuiet(deps, call.cityId, now)) ? 'heavy-quiet' : 'worker';
    const changed: string[] = [];
    for (const job of heavy) {
        if (await reword(deps, { cityId: call.cityId, jobId: job.id }, reason, now)) {
            changed.push(job.id);
        }
    }
    report(deps, call, reason, changed);
}

/** The jobs whose reason changed, logged with the ids, the count and the reason code. */
function report(
    deps: QuietWaitDeps,
    call: { readonly cityId: string; readonly workerId: string },
    reason: JobWaitReason,
    ids: string[],
): void {
    if (ids.length === 0) {
        return;
    }
    const fields = { cityId: call.cityId, workerId: call.workerId, reason, jobIds: ids, count: ids.length };
    if (reason === 'heavy-quiet') {
        deps.log.info('heavy jobs wait: every live computer is on Quiet, which takes only light work', {
            ...fields,
            code: HEAVY_QUIET_CODE,
        });
    } else {
        deps.log.info('heavy jobs wait for a computer again: one is no longer on Quiet', { ...fields, code: 'worker.heavy_quiet_cleared' });
    }
}
