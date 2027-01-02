/** The viewer's handlers over a fake host (`viewer-handlers.ts`): a story's links, and a photo that goes back to its list. */
import { describe, expect, it, vi } from 'vitest';

import type { PhotoReturn } from '../../src/viewer/photo-return.js';
import { createHandlers, type HandlerHost } from '../../src/viewer/viewer-handlers.js';
import { FakeStore, readyState } from './fake-store.js';
import { testManifest } from './fixtures.js';
import { fakeServices } from './viewer-harness.js';

function host(store: FakeStore, photoReturn?: Pick<PhotoReturn, 'back'>, services = fakeServices()): HandlerHost {
    return {
        act: (_event, action) => {
            action(store);
        },
        setOpacity: vi.fn(),
        services: () => services,
        focusTimeline: vi.fn(),
        mapMenu: vi.fn(),
        ...(photoReturn === undefined ? {} : { photoReturn: photoReturn as PhotoReturn }),
    };
}

function detail<T>(value: T): CustomEvent<T> {
    return new CustomEvent('x', { detail: value });
}

describe('the viewer handlers', () => {
    it('happyPath_aStoryOpensAndItsPlaceToo_andAPhotoFromTheListGoesBackToIt', () => {
        const store = new FakeStore(readyState());
        const handlers = createHandlers(host(store, { back: () => true }));

        handlers.onStorySelect(detail({ storyId: 's1' }));
        handlers.onPoiSelect(detail({ poiId: 'p1' }));
        handlers.onSheetClose(new Event('close'));

        expect(store.calls.map((call) => call.method)).toEqual(['openStory', 'openPoi']);
    });

    it('badPath_aPhotoNotOpenedFromTheListClosesItsSheet', () => {
        const store = new FakeStore(readyState());
        const handlers = createHandlers(host(store, { back: () => false }));

        handlers.onSheetClose(new Event('close'));

        expect(store.calls.length).toBeGreaterThan(0);
    });
    it('happyPath_todaysStreetsAndAPlaceSubGroupReachTheStore', () => {
        const store = new FakeStore(readyState());
        const handlers = createHandlers(host(store, { back: () => false }));

        handlers.onTodayStreets(detail({ checked: true }));
        handlers.onOverlayGroup(detail({ id: 'pois-evenimente', group: 'concerts', visible: false }));

        expect(store.getState().todayStreets).toBe(true);
        expect(store.callsOf('toggleOverlayGroup')).toEqual([['pois-evenimente', 'concerts', false]]);
    });

    it('happyPath_aFeaturedPlaceOfTheListIsFlownToShownAndOpened', () => {
        const manifest = testManifest();
        const pois = (manifest.pois ?? []).map((poi, index) => ({ ...poi, featured: index === 0 }));
        const [featured, ordinary] = pois;
        const store = new FakeStore(readyState({ ...manifest, pois }));
        const handlers = createHandlers(host(store));

        handlers.onFeaturedSites(detail({ checked: false }));
        handlers.onFeaturedOpen(detail({ poiId: featured?.id ?? '' }));
        expect(store.callsOf('flyTo')).toHaveLength(1);
        expect(store.getState().featuredSites).toBe(true);
        expect(store.callsOf('toggleOverlay')).toEqual([]);

        handlers.onFeaturedOpen(detail({ poiId: ordinary?.id ?? '' }));
        expect(store.callsOf('toggleOverlay')).toEqual([[ordinary?.category, true]]);
        expect(store.callsOf('openPoi')).toEqual([[featured?.id], [ordinary?.id]]);
    });

    it('badPath_aPlaceTheCityNoLongerHasOpensNothing', () => {
        const store = new FakeStore(readyState());
        createHandlers(host(store)).onFeaturedOpen(detail({ poiId: 'gone' }));
        expect(store.calls).toEqual([]);
    });

    it('happyPath_aPlaceOfTodayPickedFromTheSearchIsMarkedOnTheMap', () => {
        const store = new FakeStore(readyState());
        const markPlace = vi.fn();
        const handlers = createHandlers(host(store, { back: () => false }, fakeServices({ markPlace })));
        const today = { id: 't1', kind: 'today', icon: 'place', title: 'Piața', subtitle: '', center: [26.1, 44.43] } as const;

        handlers.onSearchSelect(detail({ result: today }));
        handlers.onSearchSelect(detail({ result: { ...today, center: null } }));

        expect(markPlace).toHaveBeenCalledTimes(1);
        expect(markPlace).toHaveBeenCalledWith([26.1, 44.43]);
    });

    it('badPath_aManifestResultIsNotMarkedAndAServiceWithoutMarksIsFine', () => {
        const store = new FakeStore(readyState());
        const markPlace = vi.fn();
        const handlers = createHandlers(host(store, { back: () => false }, fakeServices({ markPlace })));
        const photo = { id: 'uranus-1984', kind: 'photo', icon: 'photo', title: 'Uranus', subtitle: '', center: [26.1, 44.43] } as const;

        handlers.onSearchSelect(detail({ result: photo }));
        createHandlers(host(store, { back: () => false })).onSearchSelect(detail({ result: { ...photo, kind: 'today' } }));

        expect(markPlace).not.toHaveBeenCalled();
        expect(store.callsOf('openPhoto')).toEqual([['uranus-1984']]);
    });

    it('happyPath_aYearWhoseLayersLieElsewhereMovesTheCameraThere', () => {
        const manifest = testManifest((raw) => {
            const [kh9] = raw['layers'] as Record<string, unknown>[];
            Object.assign(kh9 ?? {}, {
                bounds: [
                    [20, 40],
                    [21, 41],
                ],
            });
        });
        const store = new FakeStore(readyState(manifest));
        const handlers = createHandlers(host(store, { back: () => false }));

        handlers.onYearChange(detail({ year: 1977 }));
        handlers.onYearChange(detail({ year: 1966 }));

        expect(store.callsOf('setYear')).toEqual([[1977], [1966]]);
        const flights = store.callsOf('flyTo');
        expect(flights, 'only 1977, whose layer has bounds away from the view').toHaveLength(1);
        expect(flights[0]?.[0]).toMatchObject({ center: [20.5, expect.closeTo(40.5, 1)] });
    });

    it('happyPath_withoutAReturnOfItsOwnTheBackGestureReopensTheList', () => {
        const store = new FakeStore(readyState(testManifest(), { sheet: 'photos' }));
        const handlers = createHandlers(host(store));
        const [photo] = testManifest().photos;

        handlers.onPhotoSelect(detail({ photoId: photo?.id ?? '' }));
        window.dispatchEvent(new PopStateEvent('popstate'));

        expect(store.callsOf('openSheet')).toEqual([['photos']]);
        history.replaceState(null, '');
    });
});
