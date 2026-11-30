// The georeferencer's map intents (`georef/intents.ts`) over a Mapbox map: the OSM streets drawn and dropped with the map,
// the compass's map, the keyboard's crosshair and a nudge without a selected pair.
import { FIRESTORE_PATHS } from '@hcm/shared';
import { afterEach, describe, expect, it } from 'vitest';

import { chunksLoaded } from '../../src/app/chunks.js';
import { GEOREF_MODULE } from '../../src/georef/georef.js';
import { settle } from '../app/fakes.js';
import { factoryOf, host, mapboxHandle } from '../imagery/maps.js';
import { CITY, cityDoc, golden, imageryWorld, VERSIONS } from '../imagery/world.js';

// The store's lazy chunks (the georeferencer's extras, Home's cards) finish loading inside this file (docs/LESSONS.md).
afterEach(chunksLoaded);

const UPLOAD = 'up-plan1911';

async function opened() {
    const mapbox = await mapboxHandle();
    const world = imageryWorld({
        maps: factoryOf([
            { ok: true, map: mapbox.handle },
            { ok: false, reason: 'failed' },
        ]),
    });
    world.store.docs.set(FIRESTORE_PATHS.city(CITY), cityDoc({ imagery: { rmseThresholdM: 5 } }));
    world.store.docs.set(VERSIONS(UPLOAD), golden('version.needs-gcps.json'));
    const georef = GEOREF_MODULE.create(world.services);
    georef.open([UPLOAD]);
    return { georef, mapbox };
}

describe('the georeferencer map intents', () => {
    it('happyPath_osmStreetsDrawOnTheMapAndTheCompassTurnsIt', async () => {
        const { georef, mapbox } = await opened();
        georef.intents.attachMap(host());
        await settle();

        georef.intents.setOsmStreets(true);
        georef.intents.setMapFocus(true);

        expect([georef.state.osmStreets, mapbox.native.sources.has('georef-osm')]).toEqual([true, true]);
        expect(georef.intents.compassMap?.()).toBe(mapbox.handle.port);
    });

    it('badPath_withoutAMapStreetsStayOffAndANudgeMovesNothing', async () => {
        const { georef } = await opened();
        await settle();

        const pairs = georef.state.pairs;
        georef.intents.setOsmStreets(true);
        georef.intents.nudgeMap(1, 0);

        expect([georef.state.osmStreets, georef.intents.compassMap?.() ?? null]).toEqual([false, null]);
        expect(georef.state.pairs).toBe(pairs);
    });

    it('badPath_aNewMapHostDropsTheStreetsUntilTheMapIsBack', async () => {
        const { georef } = await opened();
        georef.intents.attachMap(host());
        await settle();
        georef.intents.setOsmStreets(true);

        georef.intents.attachMap(host());
        await settle();

        expect(georef.state.osmStreets).toBe(false);
    });
});
