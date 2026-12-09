import { createLogger } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import type { PlaceActions } from '../../src/pois/actions.js';
import { DuplicateFlow } from '../../src/pois/duplicate-flow.js';
import type { PlaceEditor } from '../../src/pois/editor.js';
import type { PoisState } from '../../src/pois/state.js';
import { Store } from '../../src/state/store.js';

/** Merge into a place that was deleted while the duplicate dialog was open (behaviour A242). */
function flowWith(listIds: readonly string[], editor: PlaceEditor | null) {
    const state = {
        duplicate: { id: 'hala', title: { ro: 'Hala Matache' }, category: 'monuments', distanceM: 8 },
        list: { items: listIds.map((id) => ({ id })) },
    };
    const cell = new Store(state as unknown as PoisState, createLogger('duplicate-flow-test', { sink: () => undefined }));
    const refusals: string[] = [];
    const actions = {
        refused: (reason: string) => refusals.push(reason),
        merge: (_editor: unknown, _target: unknown, merged: () => void) => {
            merged();
            return Promise.resolve({ ok: true });
        },
        save: () => Promise.resolve({ ok: true }),
    } as unknown as PlaceActions;
    return { flow: new DuplicateFlow(cell, actions, () => editor), cell, refusals };
}

describe('DuplicateFlow.merge', () => {
    it('badPath_aTargetDeletedMeanwhileSaysItIsGoneAndClosesTheDialog @S-A242-BAD-DUPLICATE-MERGE-GONE', async () => {
        const { flow, cell, refusals } = flowWith(['hala-2'], { id: 'hala-2' } as unknown as PlaceEditor);

        expect(await flow.merge()).toBeNull();
        expect(refusals).toEqual(['gone']);
        expect(cell.state.duplicate).toBeNull();
    });

    it('badPath_noOpenPlaceClosesTheDialogWithoutAMessage', async () => {
        const { flow, cell, refusals } = flowWith(['hala', 'hala-2'], null);

        expect(await flow.merge()).toBeNull();
        expect(refusals).toEqual([]);
        expect(cell.state.duplicate).toBeNull();
    });
});

describe('DuplicateFlow: the dialog answers', () => {
    const open = { id: 'hala-2', state: { draft: null } } as unknown as PlaceEditor;

    it('happyPath_mergeIntoAListedPlaceRemovesTheOpenOneFromTheList', async () => {
        const { flow, cell, refusals } = flowWith(['hala', 'hala-2'], open);

        expect(await flow.intents().mergeDuplicate()).toEqual({ ok: true });
        expect(cell.state.list.items.map((item) => item.id)).toEqual(['hala']);
        expect(cell.state.duplicate).toBeNull();
        expect(refusals).toEqual([]);
    });

    it('happyPath_saveAnywayAndSaveWithoutAMatchSave', async () => {
        const { flow, cell } = flowWith(['hala'], open);
        const intents = flow.intents();

        expect(await intents.saveAnyway()).toEqual({ ok: true });
        expect(cell.state.duplicate).toBeNull();
        expect(await intents.save()).toEqual({ ok: true });
    });

    it('badPath_noOpenPlaceSavesNothingAndCancelCloses', async () => {
        const { flow, cell } = flowWith(['hala'], null);
        const intents = flow.intents();

        expect(await intents.save()).toBeNull();
        expect(await intents.saveAnyway()).toBeNull();
        intents.dismissDuplicate();
        expect(cell.state.duplicate).toBeNull();
    });
});

describe('DuplicateFlow.save', () => {
    it('badPath_aSameNamedPlaceNearbyOpensTheDialogInsteadOfSaving', async () => {
        const spot = { type: 'Point', coordinates: [26.0963, 44.4358] };
        const value = { category: 'markets', geometry: spot, title: { ro: 'Hala Matache' }, links: [], photoIds: [], published: true };
        const other = {
            id: 'hala',
            version: 'v1',
            category: 'monuments',
            title: value.title,
            shape: 'point',
            published: true,
            geometry: spot,
            value,
        };
        const editor = { id: 'hala-2', state: { draft: { value } } } as unknown as PlaceEditor;
        const { flow, cell } = flowWith([], editor);
        cell.update({ duplicate: null, list: { ...cell.state.list, items: [other] } } as unknown as Partial<PoisState>);

        expect(await flow.save()).toBeNull();
        expect(cell.state.duplicate?.id).toBe('hala');
    });
});
