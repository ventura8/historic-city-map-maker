/**
 * `ops.tick`'s `geocache` step (`functions/src/ops/geocache.ts`, LESSONS 852): cached Nominatim answers past their
 * `expiresAt` are deleted in bounded batches; fresh ones stay; a backlog larger than one tick's cap drains over ticks.
 */
import { FIRESTORE_PATHS, nominatimCacheDocSchema, timestampFromDate } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { GEOCODE_PRUNE_BATCH, GEOCODE_PRUNE_BATCHES, pruneGeocodeCache } from '../../src/ops/geocache.js';
import { contentDeps } from '../publish/fakes.js';

const NOW = new Date('2026-11-30T12:00:00.000Z');
const hash = (index: number) => index.toString(16).padStart(64, '0');

async function seed(deps: ReturnType<typeof contentDeps>, index: number, expiresAt: string): Promise<void> {
    await deps.documents.set(FIRESTORE_PATHS.nominatimCache(hash(index)), nominatimCacheDocSchema, {
        query: `query ${String(index)}`,
        answer: 'null',
        expiresAt: timestampFromDate(new Date(expiresAt)),
        updatedBy: 'system:assist',
        updatedAt: timestampFromDate(new Date('2026-08-01T00:00:00.000Z')),
    });
}

async function remaining(deps: ReturnType<typeof contentDeps>): Promise<number> {
    const result = await deps.documents.query(FIRESTORE_PATHS.nominatimCacheEntries, nominatimCacheDocSchema);
    return result.documents.length;
}

describe('the geocache step', () => {
    it('happyPath_expiredAnswersGoAndFreshOnesStay', async () => {
        const deps = contentDeps();
        await seed(deps, 1, '2026-11-29T00:00:00.000Z');
        await seed(deps, 2, '2026-11-30T12:00:00.000Z');
        await seed(deps, 3, '2027-01-01T00:00:00.000Z');

        await expect(pruneGeocodeCache(deps, NOW)).resolves.toBe(2);

        expect(await deps.documents.get(FIRESTORE_PATHS.nominatimCache(hash(3)), nominatimCacheDocSchema)).toBeDefined();
        expect(await remaining(deps)).toBe(1);
    });

    it('happyPath_anEmptyCacheDeletesNothing', async () => {
        await expect(pruneGeocodeCache(contentDeps(), NOW)).resolves.toBe(0);
    });

    it('badPath_aBacklogBeyondOneTicksCapDrainsOverTheNextTicks', async () => {
        const deps = contentDeps();
        const cap = GEOCODE_PRUNE_BATCH * GEOCODE_PRUNE_BATCHES;
        await Promise.all(Array.from({ length: cap + 7 }, (_, index) => seed(deps, index + 1, '2026-09-01T00:00:00.000Z')));

        await expect(pruneGeocodeCache(deps, NOW)).resolves.toBe(cap);
        expect(await remaining(deps)).toBe(7);
        await expect(pruneGeocodeCache(deps, NOW)).resolves.toBe(7);
        expect(await remaining(deps)).toBe(0);
    });
});
