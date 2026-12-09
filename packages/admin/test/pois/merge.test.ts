import type { Geometry } from '@hcm/shared';
import { describe, expect, it, vi } from 'vitest';

import type { Clock } from '../../src/app/ports.js';
import type { ContentStore, StoreFailure, StoredPage } from '../../src/content/services.js';
import {
    mergedCategories,
    mergedLinks,
    mergedPhotoIds,
    mergedPlaceValue,
    mergePlaceInto,
    rewrittenPlaceIds,
} from '../../src/pois/merge.js';
import type { PoiItem, PoiValue } from '../../src/pois/model.js';

const SPOT: Geometry = { type: 'Point', coordinates: [26.0963, 44.4358] };

function makeValue(overrides: Partial<PoiValue> = {}): PoiValue {
    return {
        category: 'eq-1940',
        geometry: SPOT,
        title: { ro: 'Hotel Dunărea' },
        links: [],
        photoIds: [],
        published: true,
        ...overrides,
    };
}

function makeItem(id: string, overrides: Partial<PoiValue> = {}): PoiItem {
    const value = makeValue(overrides);
    return {
        id,
        version: 'v1',
        category: value.category,
        title: value.title,
        yearStart: null,
        yearEnd: null,
        yearSeen: null,
        shape: 'point',
        published: value.published,
        geometry: SPOT,
        value,
    };
}

describe('merge helpers', () => {
    it('keeps both categories without duplicates', () => {
        const target = makeValue({ category: 'eq-1940' });
        const source = makeValue({ category: 'eq-1977', extraCategories: ['demolished'] });
        expect(mergedCategories(target, source)).toEqual(['eq-1977', 'demolished']);
        expect(mergedCategories(target, makeValue({ category: 'eq-1940' }))).toBeUndefined();
    });

    it('merges photoIds, links and rewrittenPlaceIds', () => {
        expect(mergedPhotoIds(['ph1'], ['ph1', 'ph2'])).toEqual(['ph1', 'ph2']);
        expect(
            mergedLinks(
                [{ url: 'https://a.example', label: 'A' }],
                [
                    { url: 'https://a.example', label: 'A2' },
                    { url: 'https://b.example', label: 'B' },
                ],
            ),
        ).toEqual([
            { url: 'https://a.example', label: 'A' },
            { url: 'https://b.example', label: 'B' },
        ]);
        expect(rewrittenPlaceIds(['p-old', 'p-other', 'p-target'], 'p-old', 'p-target')).toEqual(['p-target', 'p-other']);
    });

    it('builds mergedPlaceValue with extraCategories, photos and links', () => {
        const merged = mergedPlaceValue(
            makeValue({ category: 'eq-1940', photoIds: ['ph1'] }),
            makeValue({ category: 'eq-1977', photoIds: ['ph2'] }),
        );
        expect(merged.category).toBe('eq-1940');
        expect(merged.extraCategories).toEqual(['eq-1977']);
        expect(merged.photoIds).toEqual(['ph1', 'ph2']);
    });
});

const fakeClock: Clock = {
    now: () => 0,
    setTimeout: () => 1,
    clearTimeout: () => undefined,
};

function makeWatchQuery(answers: readonly (StoredPage<unknown> | StoreFailure)[]): ContentStore['watchQuery'] {
    let index = 0;
    const watch: ContentStore['watchQuery'] = (_collection, _schema, _query, listener, failed) => {
        const next = answers[index++];
        if (next && 'docs' in next) {
            listener(next as StoredPage<never>);
        } else if (next) {
            failed(next);
        }
        return () => undefined;
    };
    return vi.fn(watch);
}

describe('mergePlaceInto', () => {
    it('updates target only when source is new', async () => {
        const update = vi.fn().mockResolvedValue({ ok: true });
        const remove = vi.fn().mockResolvedValue({ ok: true });
        const watchQuery = vi.fn();
        const store = { update, remove, watchQuery } as unknown as ContentStore;

        const outcome = await mergePlaceInto({
            store,
            clock: fakeClock,
            cityId: 'bucharest',
            sourceId: 'p-new',
            sourceIsNew: true,
            sourceVersion: null,
            sourceValue: makeValue({ category: 'eq-1977', photoIds: ['ph2'] }),
            target: makeItem('p-1940', { category: 'eq-1940', photoIds: ['ph1'] }),
        });
        expect(outcome).toEqual({ ok: true });
        expect(update).toHaveBeenCalledTimes(1);
        expect(watchQuery).not.toHaveBeenCalled();
        expect(remove).not.toHaveBeenCalled();
    });

    it('moves media placeIds and deletes existing source place', async () => {
        const update = vi.fn().mockResolvedValue({ ok: true });
        const remove = vi.fn().mockResolvedValue({ ok: true });
        const watchQuery = makeWatchQuery([
            {
                docs: [{ id: 'ph1', path: 'cities/bucharest/photos/ph1', version: 'pv1', pending: false, data: { placeIds: ['p-1977'] } }],
                invalid: [],
                hasMore: false,
                fromCache: false,
            },
            {
                docs: [
                    {
                        id: 'lay1',
                        path: 'cities/bucharest/layers/lay1',
                        version: 'lv1',
                        pending: false,
                        data: { placeIds: ['p-1977', 'p-1940'] },
                    },
                ],
                invalid: [],
                hasMore: false,
                fromCache: false,
            },
        ]);
        const store = { update, remove, watchQuery } as unknown as ContentStore;

        const outcome = await mergePlaceInto({
            store,
            clock: fakeClock,
            cityId: 'bucharest',
            sourceId: 'p-1977',
            sourceIsNew: false,
            sourceVersion: 'sv1',
            sourceValue: makeValue({ category: 'eq-1977' }),
            target: makeItem('p-1940', { category: 'eq-1940' }),
        });
        expect(outcome).toEqual({ ok: true });
        expect(update).toHaveBeenCalledTimes(3);
        expect(remove).toHaveBeenCalledWith('cities/bucharest/pois/p-1977', 'sv1');
    });

    it('stops and returns failure if target update or media read fails', async () => {
        const failUpdate = vi.fn().mockResolvedValue({ ok: false, reason: 'conflict' });
        const store1 = { update: failUpdate } as unknown as ContentStore;
        expect(
            await mergePlaceInto({
                store: store1,
                clock: fakeClock,
                cityId: 'bucharest',
                sourceId: 'p-1977',
                sourceIsNew: false,
                sourceVersion: 'sv1',
                sourceValue: makeValue({ category: 'eq-1977' }),
                target: makeItem('p-1940'),
            }),
        ).toEqual({ ok: false, reason: 'conflict' });

        const okUpdate = vi.fn().mockResolvedValue({ ok: true });
        const failWatch = makeWatchQuery([{ kind: 'failed', code: 'internal' }]);
        const store2 = { update: okUpdate, watchQuery: failWatch } as unknown as ContentStore;
        expect(
            await mergePlaceInto({
                store: store2,
                clock: fakeClock,
                cityId: 'bucharest',
                sourceId: 'p-1977',
                sourceIsNew: false,
                sourceVersion: 'sv1',
                sourceValue: makeValue({ category: 'eq-1977' }),
                target: makeItem('p-1940'),
            }),
        ).toEqual({ ok: false, reason: 'offline' });
    });
});

describe('mergePlaceInto when moving media fails', () => {
    const request = (store: ContentStore) => ({
        store,
        clock: fakeClock,
        cityId: 'bucharest',
        sourceId: 'p-1977',
        sourceIsNew: false,
        sourceVersion: 'sv1',
        sourceValue: makeValue({ category: 'eq-1977' }),
        target: makeItem('p-1940'),
    });
    const photoPage: StoredPage<unknown> = {
        docs: [{ id: 'ph1', path: 'cities/bucharest/photos/ph1', version: 'pv1', pending: false, data: { placeIds: ['p-1977'] } }],
        invalid: [],
        hasMore: false,
        fromCache: false,
    };

    it('badPath_aPhotoThatCannotBeRewritten_stopsBeforeDeletingTheSource', async () => {
        const update = vi.fn().mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false, reason: 'conflict' });
        const remove = vi.fn();
        const store = { update, remove, watchQuery: makeWatchQuery([photoPage]) } as unknown as ContentStore;
        expect(await mergePlaceInto(request(store))).toEqual({ ok: false, reason: 'conflict' });
        expect(remove).not.toHaveBeenCalled();
    });

    it('badPath_layersUnreadable_stopsBeforeDeletingTheSource', async () => {
        const update = vi.fn().mockResolvedValue({ ok: true });
        const remove = vi.fn();
        const watchQuery = makeWatchQuery([photoPage, { kind: 'failed', code: 'internal' } as StoreFailure]);
        const store = { update, remove, watchQuery } as unknown as ContentStore;
        expect(await mergePlaceInto(request(store))).toEqual({ ok: false, reason: 'offline' });
        expect(remove).not.toHaveBeenCalled();
    });
});
