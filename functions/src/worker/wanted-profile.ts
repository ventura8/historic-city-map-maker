/**
 * The profile the owner chose for another computer (2026-12-07, `docs/research/M26-governor.md` *Another computer's profile*): the
 * admin's list of computers asks `worker.manage` `profile`, which keeps it on the worker's document (`wantedProfile`); every claim of
 * that worker answers it (`profile`) until the worker says it handled it (`profileSeen`: the wish's `at`). The latest choice wins: a
 * newer choice has another `at`, so an older confirmation never drops it.
 */
import { timestampToDate, type CallableResponse, type TimestampLike, type WorkerDoc } from '@hcm/shared';

import { omit } from '../api/objects.js';

type Wanted = NonNullable<WorkerDoc['wantedProfile']>;

/** The wish as the owner made it, now. */
export function wanted(profile: Wanted['profile'], by: string, now: TimestampLike): Pick<WorkerDoc, 'wantedProfile'> {
    return { wantedProfile: { profile, at: now, by } };
}

/** A timestamp as the wire's ISO text. */
function isoOf(time: TimestampLike): string {
    return timestampToDate(time).toISOString();
}

/** True when the worker said it handled this very wish. */
function settled(worker: WorkerDoc, seen: string | undefined): boolean {
    return worker.wantedProfile !== undefined && seen === isoOf(worker.wantedProfile.at);
}

/** The worker's document without a wish the worker handled. */
export function withoutSettled(worker: WorkerDoc, seen: string | undefined): WorkerDoc {
    return settled(worker, seen) ? omit(worker, ['wantedProfile']) : worker;
}

/** The claim's answer word: the wish the worker has not handled yet, if any. */
export function profileAnswer(worker: WorkerDoc, seen: string | undefined): Pick<CallableResponse<'worker.claim'>, 'profile'> {
    const wish = worker.wantedProfile;
    return wish === undefined || settled(worker, seen) ? {} : { profile: { chosen: wish.profile, at: isoOf(wish.at) } };
}
