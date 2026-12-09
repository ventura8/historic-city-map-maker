import { FIRESTORE_PATHS } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { saveGcpsFunction } from '../../src/imagery/save-gcps.js';
import { failureOf } from '../admin/world.js';
import { adminCall } from '../publish/fakes.js';
import {
    CITY,
    goldenGeoref,
    goldenOutput,
    readLayer,
    readVersion,
    readyWorld,
    renderedVersion,
    runningJob,
    seedJob,
    seedLayer,
    seedVersion,
    type ImageryWorld,
} from './world.js';

const CORONA = 'job-1966-0712';
const LAYER = 'kh-4a-corona-1966';

async function publishedWorld(): Promise<ImageryWorld> {
    const world = await readyWorld();
    await seedVersion(world, CORONA, renderedVersion({ state: 'published', mapbox: { tilesetId: 'owner.layer', origin: 'mts' } }));
    await seedJob(world, CORONA, runningJob({ status: 'succeeded', layerId: LAYER, versionId: CORONA }));
    await seedLayer(world, LAYER, { currentVersion: CORONA });
    return world;
}

function save(world: ImageryWorld, data: Record<string, unknown>) {
    return saveGcpsFunction(() => world.deps).run(adminCall({ cityId: CITY, ...data }));
}

describe('redraw queue ownership', () => {
    const request = { versionId: CORONA, gcps: goldenGeoref().gcps, transform: 'affine', fullResolution: true };

    it('returns the accepted redraw on a second delivery @S-A16-HAPPY-REDRAW-QUEUE', async () => {
        const world = await publishedWorld();
        world.deps.documents.contend(1);
        const first = await save(world, request);
        expect(await save(world, request)).toEqual(first);
        expect(await readLayer(world, LAYER)).toMatchObject({ pendingVersion: first.versionId });
        expect(world.deps.documents.paths(FIRESTORE_PATHS.jobs(CITY))).toHaveLength(2);
        expect(world.deps.documents.paths(FIRESTORE_PATHS.layerVersions(CITY))).toHaveLength(2);
    });

    it('refuses an unmeasurable base before claiming the layer @S-A16-BAD-REDRAW-QUEUE', async () => {
        const world = await publishedWorld();
        const version = (await readVersion(world, CORONA)) ?? renderedVersion();
        await seedVersion(world, CORONA, { ...version, output: { ...goldenOutput(), cogPath: undefined }, nativeResolution: undefined });
        expect(await failureOf(save(world, request))).toMatchObject({ details: { code: 'apiError.imagery.redrawResolution' } });
        expect((await readLayer(world, LAYER))?.pendingVersion).toBeUndefined();
        expect(world.deps.documents.paths(FIRESTORE_PATHS.jobs(CITY))).toHaveLength(1);
        expect(world.deps.documents.paths(FIRESTORE_PATHS.layerVersions(CITY))).toHaveLength(1);
    });

    it('leaves the queue and pending version intact on refusal @S-A16-BAD-REDRAW-QUEUE', async () => {
        const world = await publishedWorld();
        const other = 'rg-edited-points';
        await seedJob(world, other, runningJob({ status: 'queued', layerId: LAYER, versionId: other }));
        await seedLayer(world, LAYER, { currentVersion: CORONA, pendingVersion: other });
        expect(await failureOf(save(world, request))).toMatchObject({ details: { code: 'apiError.layers.busy' } });
        expect(await readLayer(world, LAYER)).toMatchObject({ pendingVersion: other });
        expect(world.deps.documents.paths(FIRESTORE_PATHS.jobs(CITY))).toHaveLength(2);
        expect(world.deps.documents.paths(FIRESTORE_PATHS.layerVersions(CITY))).toHaveLength(1);
    });
});
