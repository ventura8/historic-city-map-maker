import type { WorkerDoc, WorkerShare } from '@hcm/shared';

import { omit } from '../api/objects.js';
import { withDisk, type DiskWord } from './cleanup.js';
import { at, type WorkerCall } from './holder.js';
import { withoutSettled } from './wanted-profile.js';

/** The worker's document as last seen now: busy with `jobId`, or idle; its share and its disk as the claim said them. */
export function seen(
    worker: WorkerDoc,
    call: WorkerCall & DiskWord & { readonly share?: WorkerShare; readonly profileSeen?: string },
    now: Date,
    jobId?: string,
): WorkerDoc {
    const state = jobId === undefined ? { state: 'idle' as const } : { state: 'busy' as const, jobId };
    const share = call.share === undefined ? {} : { share: call.share };
    const previous = withoutSettled(omit(worker, ['jobId', 'autoHold', 'share', 'roomShort']), call.profileSeen);
    const base = { ...previous, ...share, ...state, lastSeenAt: at(now), updatedBy: call.uid, updatedAt: at(now) };
    return withDisk(base, call, now);
}
