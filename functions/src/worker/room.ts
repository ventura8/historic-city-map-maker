/**
 * Whether a queued job fits the claiming computer's disk (2026-12-02, join jn-mx0y3mkc: a laptop claimed a join, then failed at
 * `merge` with 17.2 GB needed and 16.2 GB free; `docs/research/M7-local-worker.md` → *Room before a claim*).
 *
 * A run that finds too little room before it writes (the join's room estimate, an import's canvas) records what it needs on the job
 * (`diskNeedBytes`) and hands it back without using an attempt. From then on a computer whose free disk, as its claim said it, is
 * below that need plus `DISK_NEED_MARGIN_BYTES` leaves the job to another computer; its document says which job and how much
 * (`roomShort`), and the admin's computer card says it in plain words with what to do.
 */
import { FIRESTORE_PATHS, timestampFromDate, workerDocSchema, type CallableRequest, type JobDoc } from '@hcm/shared';

import type { Ports } from '../ports/index.js';
import type { WorkerCall } from './holder.js';

/** What a claim keeps free beyond the job's own need: GDAL's side files, logs and the estimate's error. */
export const DISK_NEED_MARGIN_BYTES = 2_000_000_000;

type Disk = CallableRequest<'worker.claim'>['disk'];

/** True when the job has no recorded need, the claim said no disk (an older worker), or the free disk holds the need and margin. */
export function roomFor(job: Pick<JobDoc, 'diskNeedBytes'>, disk: Disk): boolean {
    const need = job.diskNeedBytes;
    return need === undefined || disk === undefined || disk.freeBytes >= need + DISK_NEED_MARGIN_BYTES;
}

/** The job a computer left only for its disk, with how much it needs and how much the computer has. */
export interface RoomShort {
    readonly jobId: string;
    readonly needBytes: number;
    readonly freeBytes: number;
}

/** The first queued job the disk was too small for, or undefined. */
export function shortOf(jobs: readonly { readonly id: string; readonly data: JobDoc }[], disk: Disk): RoomShort | undefined {
    if (disk === undefined) {
        return undefined;
    }
    const found = jobs.find((job) => !roomFor(job.data, disk));
    return found === undefined ? undefined : { jobId: found.id, needBytes: found.data.diskNeedBytes ?? 0, freeBytes: disk.freeBytes };
}

/** Records on the worker's document the job it left for its disk (the claim that took a job, or found none short, cleared it). */
export async function recordShort(deps: Pick<Ports, 'documents' | 'log'>, call: WorkerCall, short: RoomShort, now: Date): Promise<void> {
    const path = FIRESTORE_PATHS.worker(call.cityId, call.workerId);
    await deps.documents.transaction(async (transaction) => {
        const worker = await transaction.get(path, workerDocSchema);
        if (worker !== undefined) {
            await transaction.set(path, workerDocSchema, { ...worker, roomShort: { ...short, at: timestampFromDate(now) } });
        }
    });
    deps.log.info('worker left a job to another computer: too little disk', { cityId: call.cityId, workerId: call.workerId, ...short });
}
