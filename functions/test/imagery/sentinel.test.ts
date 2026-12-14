import { FIRESTORE_PATHS, jobDocSchema } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { autumnSentinel, startSentinel } from '../../src/imagery/sentinel-import.js';
import { CITY, NOW, readVersion, readyWorld, seedCity, seedGuard, seedLayer } from './world.js';

describe('Sentinel-2 summer imports', () => {
    it('reuses the autumn job for a manual request', async () => {
        const { deps } = await readyWorld();
        const now = new Date(NOW);
        const year = now.getUTCFullYear();
        await autumnSentinel(deps, CITY, now);
        const { jobId } = await startSentinel(deps, { cityId: CITY, year }, 'owner');
        expect(await deps.documents.get(FIRESTORE_PATHS.job(CITY, jobId), jobDocSchema)).toMatchObject({
            type: 'sentinel-import',
            createdBy: 'system:imagery',
            params: { year },
        });
        expect((await deps.documents.query(FIRESTORE_PATHS.jobs(CITY), jobDocSchema)).documents).toHaveLength(1);
    });

    it('imports in southern autumn and leaves an existing dated layer alone', async () => {
        const world = await readyWorld('2026-03-15T12:00:00Z');
        await seedCity(world, { bounds: { west: 18, east: 19, south: -35, north: -34 } });
        await autumnSentinel(world.deps, CITY, world.deps.clock.now());
        expect(await readVersion(world, 'sentinel-2-2026')).toMatchObject({ origin: 'sentinel', year: 2026 });
        await seedLayer(world, 'sentinel-2-2017-02-13', { year: 2017 });
        await expect(startSentinel(world.deps, { cityId: CITY, year: 2017 }, 'owner')).rejects.toMatchObject({
            code: 'apiError.imagery.alreadyImported',
        });
        expect(await readVersion(world, 'sentinel-2-2017')).toBeUndefined();
    });

    it('waits outside autumn and refuses unavailable years and a paused budget', async () => {
        const world = await readyWorld();
        await autumnSentinel(world.deps, CITY, new Date('2026-07-12T12:00:00Z'));
        expect(await readVersion(world, 'sentinel-2-2026')).toBeUndefined();
        for (const year of [2014, 2027]) {
            await expect(startSentinel(world.deps, { cityId: CITY, year }, 'owner')).rejects.toMatchObject({
                code: 'apiError.invalidRequest',
            });
        }
        await seedGuard(world, 'red');
        await expect(startSentinel(world.deps, { cityId: CITY, year: 2015 }, 'owner')).rejects.toMatchObject({
            code: 'apiError.guardPaused',
        });
    });
});
