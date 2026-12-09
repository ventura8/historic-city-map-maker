// The georeferencer's Map area: the rectangle of the scan that is the map becomes the version's crop ring through the fit, and Save
// sends it (`georef/map-area.ts`; S-A16-HAPPY-MAP-AREA, S-A16-BAD-MAP-AREA).
import { FIRESTORE_PATHS, mercatorToGeo, type FittedTransform } from '@hcm/shared';
import { afterEach, describe, expect, it } from 'vitest';

import { chunksLoaded } from '../../src/app/chunks.js';
import { GEOREF_MODULE } from '../../src/georef/georef.js';
import { areaCropOf, clampArea, MIN_AREA_SIDE, wholeScan } from '../../src/georef/map-area.js';
import { settle } from '../app/fakes.js';
import { answer, CITY, callsOf, cityDoc, golden, imageryWorld, VERSIONS } from '../imagery/world.js';

afterEach(chunksLoaded);

const RENDERED = 'job-1966-0712';

/** An exact map of 2 m a pixel (the georeferencer's fixtures). */
const LINEAR = {
    toGeo: (pixel) => mercatorToGeo({ x: 2_888_740 + 2 * pixel.x, y: 5_550_954 - 2 * pixel.y }),
} as Pick<FittedTransform, 'toGeo'>;

function opened() {
    const world = imageryWorld();
    world.store.docs.set(FIRESTORE_PATHS.city(CITY), cityDoc({ imagery: { rmseThresholdM: 5 } }));
    world.store.docs.set(VERSIONS(RENDERED), golden('version.awaiting-approval.json'));
    const georef = GEOREF_MODULE.create(world.services);
    georef.open([RENDERED]);
    return { ...world, georef };
}

describe('the map area', () => {
    it('happyPath_aRectangleIsOrderedRoundedAndHeldInsideTheScan', () => {
        const scan = { width: 1000, height: 800 };

        expect(clampArea({ left: 900.4, top: 700, right: -20, bottom: 50.6 }, scan)).toEqual({ left: 0, top: 51, right: 900, bottom: 700 });
        expect(clampArea({ left: 10, top: 10, right: 5000, bottom: 5000 }, scan)).toEqual({ left: 10, top: 10, right: 1000, bottom: 800 });
        expect(wholeScan(scan)).toEqual({ left: 0, top: 0, right: 1000, bottom: 800 });
    });

    it('badPath_aClickOrASliverIsNoAreaAndNoFitGivesNoRing', () => {
        const scan = { width: 1000, height: 800 };

        expect(clampArea({ left: 50, top: 50, right: 50 + MIN_AREA_SIDE - 1, bottom: 400 }, scan)).toBeNull();
        expect(areaCropOf({ left: 0, top: 0, right: 100, bottom: 100 }, null)).toBeNull();
        expect(areaCropOf(null, LINEAR)).toBeNull();
        expect(areaCropOf({ left: 0, top: 0, right: 100, bottom: 100 }, { toGeo: () => ({ lat: Number.NaN, lng: 26 }) })).toBeNull();
    });

    it('happyPath_theRingFollowsTheFourSidesClockwiseWithoutRepeatingTheStart', () => {
        const ring = areaCropOf({ left: 100, top: 200, right: 500, bottom: 600 }, LINEAR) ?? [];

        expect(ring).toHaveLength(32);
        expect(ring[0]).toEqual(LINEAR.toGeo({ x: 100, y: 200 }));
        expect(ring[8]).toEqual(LINEAR.toGeo({ x: 500, y: 200 }));
        expect(ring[16]).toEqual(LINEAR.toGeo({ x: 500, y: 600 }));
        expect(ring[24]).toEqual(LINEAR.toGeo({ x: 100, y: 600 }));
    });

    it('happyPath_aDrawnAreaIsAnUnsavedChangeSaveSendsItAsTheCropAndDiscardDropsIt @S-A16-HAPPY-MAP-AREA', async () => {
        const { georef, callables } = opened();
        await settle();
        answer(callables, 'imagery.saveGcps', () => ({ jobId: 'new-job', versionId: 'new-job', resumed: false }));

        georef.intents.setAreaTool(true);
        georef.intents.setArea({ left: 300, top: 250, right: 100, bottom: 40 });
        georef.intents.setMarginMode('hull');
        const drawn = [georef.state.areaTool, georef.state.area, georef.state.dirty, georef.hasUnsavedChanges()];
        georef.intents.discard();
        expect(georef.state.marginChoice).toBeUndefined();
        georef.intents.setMarginMode('hull');
        georef.intents.setMarginMode(georef.state.version?.marginMode ?? 'off');
        // Choosing the version's own margin again is no change: nothing is sent for it.
        expect(georef.state.marginChoice).toBeUndefined();
        georef.intents.discard();
        const discarded = [georef.state.area, georef.state.dirty];
        georef.intents.setArea({ left: 100, top: 40, right: 300, bottom: 250 });
        const saved = await georef.intents.save();

        expect(drawn).toEqual([true, { left: 100, top: 40, right: 300, bottom: 250 }, true, true]);
        expect(discarded).toEqual([null, false]);
        const request = callsOf(callables, 'imagery.saveGcps')[0] as { crop: unknown[] };
        expect([saved, request.crop.length]).toEqual([true, 32]);
        expect([georef.state.area, georef.state.areaTool, georef.state.dirty]).toEqual([null, false, false]);
    });

    it('badPath_aSliverIsDroppedAndClearingTheAreaLeavesNothingToSave @S-A16-BAD-MAP-AREA', async () => {
        const { georef, callables } = opened();
        await settle();

        georef.intents.setArea({ left: 10, top: 10, right: 12, bottom: 300 });
        const sliver = [georef.state.area, georef.state.dirty];
        const refusedAfterSliver = georef.state.areaRefused;
        georef.intents.setArea({ left: 10, top: 10, right: 300, bottom: 300 });
        georef.intents.setArea(null);
        georef.intents.setAreaTool(false);

        expect(sliver).toEqual([null, false]);
        expect(refusedAfterSliver).toBe(true);
        expect([georef.state.area, georef.state.dirty, georef.state.areaTool, georef.state.areaRefused]).toEqual([
            null,
            false,
            false,
            false,
        ]);
        expect(callsOf(callables, 'imagery.saveGcps')).toEqual([]);
    });
});
