/**
 * M32 (`docs/research/M32-spot.md` §4): CNES's SPOT scenes in the Imagery area: searched only while the city's SPOT source is on, with or
 * without a USGS account; imported only with the owner's key, on Google Cloud alone, under the Etalab licence with CNES's credit.
 */
import {
    JOB_MAX_ATTEMPTS,
    SPOT_DATASETS,
    USGS_DATASETS,
    timestampFromDate,
    type CityDoc,
    type JobDoc,
    type SetupStatusDoc,
} from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { importFunction } from '../../src/imagery/import.js';
import { runOnFunction } from '../../src/imagery/run-on.js';
import { sceneFields } from '../../src/imagery/scene-record.js';
import { searchFunction } from '../../src/imagery/search.js';
import { runImageryTick } from '../../src/imagery/tick.js';
import { monthlyHarvest } from '../../src/imagery/tick-maintenance.js';
import { UpstreamError } from '../../src/ports/errors.js';
import { failureOf } from '../admin/world.js';
import { adminCall } from '../publish/fakes.js';
import { sceneRecord } from '../support/imagery-fakes.js';
import {
    BOUNDS,
    CITY,
    NOW,
    readJob,
    readScene,
    readVersion,
    readyWorld,
    seedJob,
    seedCity,
    seedScene,
    seedSetup,
    type ImageryWorld,
} from './world.js';

const SCENE = '20942599107140921302P';
const KEY = 'e2e-geodes-key-ok';
const SPOT_ON = { sources: { spot: true } } as const;
const SPOT_ALONE = { sources: { usgs: false, landsat: false, spot: true } } as const;
/** Found by a search so long ago that the monthly one is due. */
const LAST_YEARS = {
    dataset: 'SWH_SPOT123_L1',
    sensor: 'SPOT2',
    harvestedAt: timestampFromDate(new Date('2025-01-01T00:00:00Z')),
} as const;
const RECORDS = {
    SWH_SPOT123_L1: [
        sceneRecord(SCENE, { acquisitionDate: '1991-07-14', cloudCover: 4, metadata: { platform: 'SPOT1' }, resolutionM: 20 }),
    ],
};

async function spotWorld(city: Partial<CityDoc> = SPOT_ON, setup: Partial<SetupStatusDoc> = {}): Promise<ImageryWorld> {
    const world = await readyWorld(NOW, RECORDS);
    await seedCity(world, city);
    await seedSetup(world, setup);
    return world;
}

function search(world: ImageryWorld, datasets?: readonly string[]) {
    return searchFunction(() => world.deps).run(adminCall({ cityId: CITY, ...(datasets === undefined ? {} : { datasets }) }));
}

/** A world with a SPOT scene in the list and the key saved (or not). */
async function importWorld(key: string | null = KEY): Promise<ImageryWorld> {
    const world = await spotWorld();
    if (key !== null) {
        await world.deps.secrets.write('geodes-api-key', key);
    }
    await seedScene(world, SCENE, { dataset: 'SWH_SPOT123_L1', sensor: 'SPOT2', acquisitionDate: '1991-07-14', resolutionM: 10 });
    return world;
}

/** The job as the pipeline, or a run that died, left it. */
async function put(world: ImageryWorld, jobId: string, changes: Partial<JobDoc>): Promise<void> {
    await seedJob(world, jobId, { ...(await readJob(world, jobId)), ...changes } as JobDoc);
}

function importScene(world: ImageryWorld) {
    return importFunction(() => world.deps).run(adminCall({ cityId: CITY, entityId: SCENE }));
}

describe('SPOT: the search', () => {
    it('happyPath_aMapWithSpotOnSearchesUsgsAndCnes @S-A244-HAPPY-SEARCH', async () => {
        const world = await spotWorld();

        const response = await search(world);

        expect(Object.keys(response.datasets ?? {})).toEqual([...USGS_DATASETS, ...SPOT_DATASETS]);
        expect(response.datasets?.SWH_SPOT123_L1).toEqual({ state: 'done', found: 1 });
        expect(world.spot.recorder.argsOf('search').map(([, request]) => request)).toContainEqual(
            expect.objectContaining({ maxCloud: 40 }),
        );
        expect(await readScene(world, SCENE)).toMatchObject({ dataset: 'SWH_SPOT123_L1', sensor: 'SPOT1', resolutionM: 20 });
    });

    it('happyPath_aMapWithSpotAloneNeedsNoUsgsAccount @S-A244-HAPPY-NO-USGS', async () => {
        const world = await spotWorld(SPOT_ALONE, { usgs: { state: 'missing' } });

        const response = await search(world);

        expect(Object.keys(response.datasets ?? {})).toEqual([...SPOT_DATASETS]);
        expect(world.scenes.recorder.argsOf('search')).toEqual([]);
    });

    it('badPath_withoutTheUsgsAccountItsSourcesAreLeftOutAndTheLogSaysSo @S-A244-BAD-USGS-MISSING', async () => {
        const world = await spotWorld(SPOT_ON, { usgs: { state: 'missing' } });

        const response = await search(world);

        expect(Object.keys(response.datasets ?? {})).toEqual([...SPOT_DATASETS]);
        expect(world.deps.recording.records.map((record) => record.message)).toContain(
            'usgs sources left out of the search: the account is not connected',
        );
    });

    it('badPath_withSpotOffCnesIsNeverAsked @S-A244-BAD-OFF', async () => {
        const world = await spotWorld({});

        await search(world, ['corona2', 'SWH_SPOT5_L1']);

        expect(world.spot.recorder.argsOf('search')).toEqual([]);
        expect(world.scenes.recorder.argsOf('search')).toHaveLength(1);
    });

    it.each([
        ['unavailable', 'apiError.geodes.unavailable'],
        ['rateLimited', 'apiError.rateLimited'],
    ] as const)('badPath_cnes_%s_saysWhoDidNotAnswer @S-A244-BAD-SEARCH', async (failure, code) => {
        const world = await spotWorld(SPOT_ALONE);
        for (const dataset of SPOT_DATASETS) {
            world.spot.failing.set(dataset, new UpstreamError('geodes', failure));
        }

        expect(await failureOf(search(world))).toMatchObject({ message: code });
    });

    it('happyPath_theMonthlySearchRunsForSpotAloneAndStopsWithNothingToSearch', async () => {
        const world = await spotWorld(SPOT_ALONE, { usgs: { state: 'missing' } });
        await seedScene(world, SCENE, LAST_YEARS);
        await monthlyHarvest(world.deps, CITY, new Date(NOW));
        expect(world.spot.recorder.argsOf('search')).toHaveLength(SPOT_DATASETS.length);

        const off = await spotWorld({ sources: { usgs: false, landsat: false } }, { usgs: { state: 'missing' } });
        await seedScene(off, SCENE, LAST_YEARS);
        await monthlyHarvest(off.deps, CITY, new Date(NOW));
        expect(off.spot.recorder.argsOf('search')).toEqual([]);
    });

    it.each([
        ['SWH_SPOT123_L1', 'SPOT3', 'SPOT3'],
        ['SWH_SPOT123_L1', '', 'SPOT2'],
        ['SWH_SPOT4_L1', 'SPOT4', 'SPOT4'],
        ['SWH_SPOT5_L1', 'SPOT5', 'SPOT5'],
    ] as const)('happyPath_aSceneOf_%s_by_%s_is_%s', (dataset, platform, sensor) => {
        expect(sceneFields(sceneRecord('S1', { metadata: { platform } }), dataset, BOUNDS)?.sensor).toBe(sensor);
    });
});

describe('SPOT: the import', () => {
    it('happyPath_theImportRunsInTheCloudUnderTheEtalabLicence @S-A244-HAPPY-IMPORT', async () => {
        const world = await importWorld();

        const { jobId } = await importScene(world);

        expect(await readJob(world, jobId)).toMatchObject({
            type: 'usgs-import',
            runOn: 'cloud',
            params: { entityId: SCENE, dataset: 'SWH_SPOT123_L1', sensor: 'SPOT2' },
        });
        expect(await readVersion(world, jobId)).toMatchObject({ approvedLicence: 'etalab-2.0' });
        expect(world.scenes.recorder.argsOf('downloadOptions')).toEqual([]);
    });

    it('badPath_withoutTheKeyNothingIsQueuedAndItSaysWhereToPasteIt @S-A244-BAD-NO-KEY', async () => {
        const world = await importWorld(null);

        expect(await failureOf(importScene(world))).toMatchObject({ message: 'apiError.geodes.notConfigured' });
        expect((await readScene(world, SCENE))?.status).toBe('candidate');
    });

    it('badPath_aSceneOnTapeIsAskedForPastTheAttemptsOfAJob @S-P36-BAD-TAPE-LONG', async () => {
        const world = await importWorld();
        const { jobId } = await importScene(world);
        await runImageryTick(world.deps);

        for (let wait = 0; wait < JOB_MAX_ATTEMPTS * 3; wait += 1) {
            expect(await readJob(world, jobId)).toMatchObject({ status: 'starting', attempt: 1 });
            await put(world, jobId, { status: 'waiting_usgs', waitReason: 'geodes-preparing', retryAt: LAST_YEARS.harvestedAt });
            await runImageryTick(world.deps);
        }

        expect(world.jobs.runs.filter((run) => run.env['JOB_ID'] === jobId)).toHaveLength(JOB_MAX_ATTEMPTS * 3 + 1);
    });

    it('badPath_aRunThatIsLostStillUsesItsAttempt @S-P36-BAD-TAPE-LONG', async () => {
        const world = await importWorld();
        const { jobId } = await importScene(world);
        await put(world, jobId, { status: 'running', attempt: JOB_MAX_ATTEMPTS, machine: 'fetch' });

        await runImageryTick(world.deps);

        expect(await readJob(world, jobId)).toMatchObject({ status: 'failed', error: { code: 'apiError.imagery.attemptsExhausted' } });
    });

    it('badPath_aSpotImportNeverMovesToAComputer @S-A244-BAD-LOCAL', async () => {
        const world = await importWorld();
        const { jobId } = await importScene(world);

        const moved = runOnFunction(() => world.deps).run(adminCall({ cityId: CITY, jobId, runOn: 'local' }));

        expect(await failureOf(moved)).toMatchObject({ message: 'apiError.geodes.cloudOnly' });
        expect((await readJob(world, jobId))?.runOn).toBe('cloud');
    });
});
