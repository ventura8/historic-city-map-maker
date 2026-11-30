/**
 * `ops.tick`'s `geocache` step (M4 §4.2, LESSONS 852): the polite geocoder checks a cached Nominatim answer's
 * `expiresAt` only when it reads it, so an answer never asked again stayed forever. The step deletes the expired ones,
 * oldest first, in batches of `GEOCODE_PRUNE_BATCH` and at most `GEOCODE_PRUNE_BATCHES` batches a tick, so one tick
 * stays short and a backlog drains over the next ticks. Done in code, not with a Firestore TTL policy (a cloud change).
 */
import { FIRESTORE_PATHS, nominatimCacheDocSchema, timestampFromDate } from '@hcm/shared';

import type { Ports } from '../ports/index.js';

export type GeocacheStepDeps = Pick<Ports, 'documents'>;

export const GEOCODE_PRUNE_BATCH = 200;
export const GEOCODE_PRUNE_BATCHES = 5;

async function pruneBatch(deps: GeocacheStepDeps, now: Date): Promise<number> {
    const expired = await deps.documents.query(FIRESTORE_PATHS.nominatimCacheEntries, nominatimCacheDocSchema, {
        where: [['expiresAt', '<=', timestampFromDate(now)]],
        orderBy: ['expiresAt', 'asc'],
        limit: GEOCODE_PRUNE_BATCH,
    });
    // An entry that fails its schema is unreadable to the geocoder too; it goes when its own expiry has passed.
    await Promise.all(expired.documents.map((entry) => deps.documents.delete(entry.path)));
    return expired.documents.length;
}

/** Deletes the cache entries past `expiresAt`, at most `GEOCODE_PRUNE_BATCH * GEOCODE_PRUNE_BATCHES`; returns how many. */
export async function pruneGeocodeCache(deps: GeocacheStepDeps, now: Date): Promise<number> {
    let total = 0;
    for (let batch = 0; batch < GEOCODE_PRUNE_BATCHES; batch += 1) {
        const deleted = await pruneBatch(deps, now);
        total += deleted;
        if (deleted < GEOCODE_PRUNE_BATCH) {
            break;
        }
    }
    return total;
}
