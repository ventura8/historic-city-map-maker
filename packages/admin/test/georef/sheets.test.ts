/**
 * M20 §24: the georeferencer on one sheet of a series (`src/georef/sheet-doc.ts`, `persist.ts`): the sheet's own pairs, its place and
 * error, the scan pane opening on its box, Save to `imagery.saveSheetGcps`, Exclude sheet, and List the sheets when none is listed.
 */
import { FIRESTORE_PATHS } from '@hcm/shared';
import { afterEach, describe, expect, it } from 'vitest';

import { chunksLoaded } from '../../src/app/chunks.js';
import { GEOREF_MODULE } from '../../src/georef/georef.js';
import { sheetViewOf, withSheet } from '../../src/georef/sheet-doc.js';
import { failure, settle } from '../app/fakes.js';
import { at } from '../content/world.js';
import { answer, CITY, callsOf, cityDoc, golden, imageryWorld, VERSIONS } from '../imagery/world.js';
import { pair } from './fixtures.js';

afterEach(chunksLoaded);

const UPLOAD = 'up-plan1911';
const SHEETS = (id: string): string => FIRESTORE_PATHS.versionSheet(CITY, UPLOAD, id);
const BOX = { x: 4000, y: 0, width: 4000, height: 6000 };
const STAMP = { updatedBy: 'system:pipeline', updatedAt: at('2026-12-02T08:00:00.000Z') };
const OWN = [pair('g1', 4100, 100), pair('g2', 7900, 100, 0.01), pair('g3', 7900, 5900, 0.02)];

function setup(sheets = true) {
    const world = imageryWorld();
    world.store.docs.set(FIRESTORE_PATHS.city(CITY), cityDoc({ imagery: { rmseThresholdM: 5 } }));
    world.store.docs.set(VERSIONS(UPLOAD), golden('version.needs-gcps.json'));
    if (sheets) {
        world.store.docs.set(SHEETS('s0000'), { index: 0, name: 'pag-001.tif', box: { ...BOX, x: 0 }, ...STAMP });
        const georef = { method: 'gcps', transform: 'affine', gcps: OWN, fitRmseM: 12 };
        world.store.docs.set(SHEETS('s0001'), { index: 1, name: 'pag-002.tif', box: BOX, georef, wholeMapErrorM: 94, ...STAMP });
    }
    return { ...world, georef: GEOREF_MODULE.create(world.services) };
}

describe('the georeferencer on one sheet', () => {
    it('happyPath_aSheetOpensWithItsOwnPairsItsPlaceAndItsError @S-A240-HAPPY-SHEET-GEOREF', async () => {
        const { georef } = setup();

        georef.open([UPLOAD, 's0001']);
        await settle();

        expect(georef.state.sheet).toEqual({
            ...{ id: 's0001', index: 1, name: 'pag-002.tif', excluded: false, errorM: 12 },
            ...{ position: 2, total: 2, previous: 's0000', next: null },
        });
        expect(georef.state.pairs.map((gcp) => gcp.id)).toEqual(['g1', 'g2', 'g3']);
        expect(georef.state.version?.opening).toEqual(BOX);
        georef.open([UPLOAD, 's0000']);
        await settle();
        expect([georef.state.pairs, georef.state.sheet?.next]).toEqual([[], 's0001']);
    });

    it('happyPath_saveSendsTheSheetsPairsAndExcludeAsksTheServer @S-A240-HAPPY-SHEET-GEOREF', async () => {
        const { georef, callables, notices } = setup();
        answer(callables, 'imagery.saveSheetGcps', (request) => ({ sheetId: request.sheetId, fitRmseM: 3 }));
        answer(callables, 'imagery.excludeSheet', (request) => ({ sheetId: request.sheetId, excluded: request.excluded }));
        georef.open([UPLOAD, 's0001']);
        await settle();
        georef.intents.movePixel('g1', { x: 4200, y: 200 });

        expect(await georef.intents.save()).toBe(true);
        expect(await georef.intents.excludeSheet(true)).toBe(true);

        expect(callsOf(callables, 'imagery.saveSheetGcps')).toEqual([
            expect.objectContaining({ cityId: 'bucharest', versionId: UPLOAD, sheetId: 's0001', transform: 'affine' }),
        ]);
        expect(callsOf(callables, 'imagery.saveGcps')).toEqual([]);
        expect(callsOf(callables, 'imagery.excludeSheet')).toEqual([
            { cityId: 'bucharest', versionId: UPLOAD, sheetId: 's0001', excluded: true },
        ]);
        expect([georef.state.dirty, notices]).toEqual([false, [{ key: 'adminContent.georef.sheet.saved' }]]);
    });

    it('save points stores the edit on the open sheet and leaves the whole version alone', async () => {
        const { georef, callables } = setup();
        answer(callables, 'imagery.saveSheetGcps', (request) => ({ sheetId: request.sheetId, fitRmseM: 3 }));
        georef.open([UPLOAD, 's0001']);
        await settle();
        georef.intents.movePixel('g1', { x: 4200, y: 200 });

        expect(await georef.intents.savePoints()).toBe(true);
        expect(callsOf(callables, 'imagery.saveSheetGcps')).toMatchObject([
            { versionId: UPLOAD, sheetId: 's0001', gcps: [{ id: 'g1', pixel: { x: 4200, y: 200 } }, { id: 'g2' }, { id: 'g3' }] },
        ]);
        expect(callsOf(callables, 'imagery.saveGcps')).toEqual([]);
        expect(georef.state.sheet?.id).toBe('s0001');
        expect(georef.state.dirty).toBe(false);
    });

    it('badPath_refusalsAreShownAndNothingIsSaved @S-A240-BAD-SHEET-GEOREF', async () => {
        const { georef, callables } = setup();
        callables.fail('imagery.saveSheetGcps', failure('invalid-argument', 'apiError.imagery.gcpOutsideSheet'));
        callables.fail('imagery.excludeSheet', failure('not-found', 'apiError.notFound'));
        georef.open([UPLOAD, 's0001']);
        await settle();
        georef.intents.movePixel('g1', { x: 4200, y: 200 });

        expect(await georef.intents.save()).toBe(false);
        expect(georef.state.refusal).toMatchObject({ key: 'apiError.imagery.gcpOutsideSheet' });
        expect(await georef.intents.excludeSheet(true)).toBe(false);
        expect(georef.state.refusal).toMatchObject({ key: 'apiError.notFound' });
        expect(georef.state.dirty).toBe(true);
    });

    it('badPath_aSheetNotListedOffersListTheSheets @S-A240-BAD-SHEET-GEOREF', async () => {
        const { georef, callables, notices } = setup(false);
        answer(callables, 'imagery.applySheets', (request) => ({ jobId: request.versionId, versionId: request.versionId, listed: 2 }));
        georef.open([UPLOAD, 's0000']);
        await settle();

        expect([georef.state.sheet, georef.state.sheetMissing]).toEqual([null, true]);
        expect(await georef.intents.listSheets()).toBe(true);
        expect(notices).toEqual([{ key: 'adminContent.georef.sheet.listing' }]);
        callables.fail('imagery.applySheets', failure('failed-precondition', 'apiError.imagery.notSeries'));
        expect(await georef.intents.listSheets()).toBe(false);
        expect(georef.state.refusal).toMatchObject({ key: 'apiError.imagery.notSeries' });
        georef.close();
        expect(await georef.intents.excludeSheet(true)).toBe(false);
        expect(await georef.intents.listSheets()).toBe(false);
    });

    it('badPath_aRefusalStaysWhenTheCityArrivesAfterItAndGoesWithTheNextEdit @S-A240-BAD-SHEET-GEOREF', async () => {
        const { georef, callables, store } = setup();
        georef.open([UPLOAD, 's0001']);
        await settle();
        callables.fail('imagery.excludeSheet', failure('not-found', 'apiError.notFound'));
        expect(await georef.intents.excludeSheet(true)).toBe(false);

        store.put(FIRESTORE_PATHS.city(CITY), cityDoc({ imagery: { rmseThresholdM: 50 } }));
        await settle();
        expect(georef.state.thresholdM).toBe(50);
        expect(georef.state.refusal).toMatchObject({ key: 'apiError.notFound' });

        georef.intents.movePixel('g1', { x: 4200, y: 200 });
        expect(georef.state.refusal).toBeNull();
    });

    it('happyPath_aWholeMapRouteHasNoSheetAndOddIdsAreIgnored', async () => {
        const { georef } = setup();
        georef.open([UPLOAD, 'nope']);
        await settle();
        expect([georef.state.sheet, georef.state.sheetMissing, georef.state.version?.id]).toEqual([null, false, UPLOAD]);
    });

    it('helpers_withSheetAndSheetViewOf', () => {
        const version = golden('version.awaiting-approval.json') as Parameters<typeof withSheet>[0];
        const sheet = { index: 0, name: 'a', box: BOX, ...STAMP };
        expect(withSheet(version, sheet)).not.toHaveProperty('georef');
        expect(sheetViewOf('s0000', { ...sheet, excluded: true }, [])).toMatchObject({
            position: 0,
            total: 0,
            errorM: null,
            excluded: true,
        });
    });
});
