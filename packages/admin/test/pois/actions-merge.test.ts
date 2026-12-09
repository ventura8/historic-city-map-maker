import { FIRESTORE_PATHS } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { PlaceActions } from '../../src/pois/actions.js';
import type { PlaceEditor } from '../../src/pois/editor.js';
import type { PoiItem, PoiValue } from '../../src/pois/model.js';
import { CITY, seededWorld } from './world.js';

/**
 * Merging the open place into a duplicate (PlaceActions.merge) and a delete refused as denied: what the admin is told,
 * and that the busy flag goes back down.
 */

const VALUE: PoiValue = {
    category: 'biserici',
    geometry: { type: 'Point', coordinates: [26.0963, 44.4358] },
    title: { ro: 'Stavropoleos' },
    links: [],
    photoIds: [],
    published: true,
};

const TARGET: PoiItem = {
    id: 'stavropoleos',
    version: 'v1',
    category: 'biserici',
    title: VALUE.title,
    yearStart: null,
    yearEnd: null,
    yearSeen: null,
    shape: 'point',
    published: true,
    geometry: VALUE.geometry,
    value: VALUE,
} as PoiItem;

function editor(draft: unknown): PlaceEditor {
    return { id: 'p-new', state: { draft } } as unknown as PlaceEditor;
}

function newDraft(): unknown {
    return { isNew: true, base: null, value: VALUE };
}

describe('PlaceActions.merge', () => {
    it('happyPath_mergingANewPlaceIntoItsDuplicateSaysMergedAndClosesIt', async () => {
        const world = seededWorld();
        const busy: (boolean | undefined)[] = [];
        const actions = new PlaceActions(world.services, (patch) => busy.push(patch.busy));
        const stamp = world.store.docs.get(FIRESTORE_PATHS.poi(CITY, 'stavropoleos'))?.['updatedAt'] as {
            seconds: number;
            nanoseconds: number;
        };
        const version = new Date(stamp.seconds * 1000 + stamp.nanoseconds / 1_000_000).toISOString();
        let closed = 0;

        const outcome = await actions.merge(editor(newDraft()), { ...TARGET, version }, () => {
            closed += 1;
        });

        expect(outcome).toEqual({ ok: true });
        expect(closed).toBe(1);
        expect(busy).toEqual([true, false]);
        expect(world.notices.at(-1)?.key).toBe('adminContent.pois.duplicate.merged');
    });

    it('badPath_aRefusedMergeSaysWhyAndKeepsThePlaceOpen', async () => {
        const world = seededWorld();
        const actions = new PlaceActions(world.services, () => undefined);
        world.store.outcomes.push({ ok: false, reason: 'denied' });
        let closed = 0;

        const outcome = await actions.merge(editor({ isNew: false, base: { version: 'v9' }, value: VALUE }), TARGET, () => {
            closed += 1;
        });

        expect(outcome).toEqual({ ok: false, reason: 'denied' });
        expect(closed).toBe(0);
        expect(world.denials.count).toBe(1);
        expect(world.notices.at(-1)?.key).toBe('adminContent.pois.denied');
    });

    it('badPath_noDraftOpenMergesNothing', async () => {
        const world = seededWorld();
        const actions = new PlaceActions(world.services, () => undefined);
        expect(await actions.merge(editor(null), TARGET, () => undefined)).toBeNull();
        expect(world.notices).toEqual([]);
    });
});

describe('PlaceActions.remove refused as denied', () => {
    it('badPath_aDeniedDeleteAsksWhoThisIsAndOffersTryAgain', async () => {
        const world = seededWorld();
        const actions = new PlaceActions(world.services, () => undefined);
        world.store.outcomes.push({ ok: false, reason: 'denied' });

        const outcome = await actions.remove(editor({ isNew: false, base: { version: 'v1' }, value: VALUE }), () => undefined);

        expect(outcome).toEqual({ ok: false, reason: 'denied' });
        expect(world.denials.count).toBe(1);
        expect(world.notices.at(-1)?.action?.key).toBe('adminContent.common.retry');
    });
});
