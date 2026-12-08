import { expect, it } from 'vitest';

import { saveGcpsFunction } from '../../src/imagery/save-gcps.js';
import { adminCall } from '../publish/fakes.js';
import { CITY, goldenGeoref, readJob, readVersion, readyWorld, renderedVersion, runningJob, seedJob, seedVersion } from './world.js';

it('keeps the saved crop when a later points-only save omits it', async () => {
    const world = await readyWorld();
    const version = renderedVersion({ state: 'needs_gcps' });
    const versionId = version.jobId;
    const job = runningJob({ status: 'awaiting_gcps', waitReason: 'gcps' });
    await seedVersion(world, versionId, version);
    await seedJob(world, versionId, job);
    const crop = [
        { lat: 44.5, lng: 26 },
        { lat: 44.5, lng: 26.1 },
        { lat: 44.4, lng: 26.1 },
    ];
    const { gcps, transform } = goldenGeoref();
    const request = { cityId: CITY, versionId, gcps, transform, saveOnly: true };
    const callable = saveGcpsFunction(() => world.deps);

    await callable.run(adminCall({ ...request, crop }));
    expect((await readVersion(world, versionId))?.crop).toEqual(crop);
    await callable.run(adminCall(request));
    expect(await readVersion(world, versionId)).toMatchObject({ state: 'needs_gcps', crop });
    expect(await readJob(world, versionId)).toEqual(job);
});
