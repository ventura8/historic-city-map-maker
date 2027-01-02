import type { Layer, Manifest, MapView, Poi } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { freeArea, type FreeArea } from '../../src/viewer/fit-view.js';
import { viewForLayer, viewForPlace, viewForYear } from '../../src/viewer/year-view.js';
import { readyState } from './fake-store.js';
import { testManifest } from './fixtures.js';

const CITY: MapView = { center: [26.1, 44.43], zoom: 13, bearing: 0 };
const WINDOW: FreeArea = { width: 1280, height: 800, offset: [0, 0] };
/** The 1945 Otopeni de Sus sheet: north of the city view. */
const OTOPENI = [
    [25.947, 44.531],
    [26.139, 44.624],
];

function withBounds(bounds: unknown[] | undefined): Manifest {
    return testManifest((raw) => {
        for (const layer of raw['layers'] as Record<string, unknown>[]) {
            layer['bounds'] = bounds;
        }
    });
}

describe('viewForYear', () => {
    it('happyPath_aYearWhoseLayersAreOutOfViewMovesToThem', () => {
        const view = viewForYear(withBounds(OTOPENI), 1966, CITY, WINDOW);
        expect(view?.center[0]).toBeCloseTo(26.043, 3);
        expect(view?.center[1]).toBeCloseTo(44.5775, 2);
        expect(view?.zoom).toBeGreaterThanOrEqual(10);
        expect(view?.zoom).toBeLessThanOrEqual(13);
        expect(view?.bearing).toBe(0);
    });

    it('happyPath_aLayerAlreadyInViewKeepsTheCamera', () => {
        expect(
            viewForYear(
                withBounds([
                    [26, 44.4],
                    [26.2, 44.5],
                ]),
                1966,
                CITY,
                WINDOW,
            ),
        ).toBeNull();
    });

    it('badPath_todayNoManifestNoLayerOrNoBoundsKeepTheCamera', () => {
        expect(viewForYear(withBounds(OTOPENI), null, CITY, WINDOW)).toBeNull();
        expect(viewForYear(null, 1966, CITY, WINDOW)).toBeNull();
        expect(viewForYear(withBounds(OTOPENI), 1800, CITY, WINDOW)).toBeNull();
        expect(viewForYear(withBounds(undefined), 1966, CITY, WINDOW)).toBeNull();
    });

    it('badPath_aTinyBoxIsNeverZoomedPastTheCurrentZoom', () => {
        const view = viewForYear(
            withBounds([
                [25, 44],
                [25.0001, 44.0001],
            ]),
            1966,
            CITY,
            { width: 4000, height: 4000, offset: [0, 0] },
        );
        expect(view?.zoom).toBe(13);
    });
});

/** Where `point` lands on a north-up map showing `view`, CSS px from its middle (right, down). */
function onScreen(view: MapView, [lng, lat]: readonly [number, number]): readonly [number, number] {
    const world = 512 * 2 ** view.zoom;
    const y = (value: number): number => Math.log(Math.tan(Math.PI / 4 + (value * Math.PI) / 360)) / (2 * Math.PI);
    return [((lng - view.center[0]) / 360) * world, (y(view.center[1]) - y(lat)) * world];
}

/** A park's plan, about twice as tall as wide (Parcul Carol I, 1906). */
const PARK: readonly [readonly [number, number], readonly [number, number]] = [
    [26.0915, 44.4085],
    [26.1014, 44.4205],
];
const PHONE = { width: 412, height: 915 };

function planOf(placeId: string, bounds: Layer['bounds']): Layer {
    const [layer] = testManifest().layers;
    return { ...layer, id: 'plan', placeIds: [placeId], bounds, maxzoom: 18 } as Layer;
}

function place(extra: Partial<Poi> = {}): Poi {
    return {
        id: 'park',
        category: 'c',
        title: { ro: 'Parc' },
        links: [],
        geometry: { type: 'Point', coordinates: [26.096, 44.414] },
        ...extra,
    };
}

describe('viewForPlace', () => {
    const manifest = (...layers: Layer[]): Manifest => ({ ...testManifest(), layers });

    it('happyPath_aTallPlanIsWholeInTheUpperHalfOfAPhoneOverTheOpenPage', () => {
        const area = freeArea({ ...readyState(), windowClass: 'compact', compactHeight: false, dockable: false }, PHONE);
        const view = viewForPlace(manifest(planOf('park', PARK as Layer['bounds'])), place(), { ...CITY, zoom: 19 }, area);
        const shown = view ?? CITY;
        const [left, bottom] = onScreen(shown, PARK[0]);
        const [right, top] = onScreen(shown, PARK[1]);
        expect(left).toBeGreaterThan(-PHONE.width / 2);
        expect(top).toBeGreaterThan(-PHONE.height / 2);
        expect(bottom).toBeLessThan(0);
        expect(right).toBeLessThan(PHONE.width / 2);
        expect(view?.zoom).toBeGreaterThan(13.5);
    });

    it('happyPath_aSmallBuildingIsShownLargerThanAParkWhateverTheZoomWas', () => {
        const building: Layer['bounds'] = [
            [26.0762, 44.4474],
            [26.0769, 44.448],
        ];
        const near = viewForPlace(
            manifest(planOf('park', building)),
            place({ geometry: { type: 'Point', coordinates: [26.0765, 44.4477] } }),
            CITY,
            WINDOW,
        );
        const park = viewForPlace(manifest(planOf('park', PARK as Layer['bounds'])), place(), { ...CITY, zoom: 19 }, WINDOW);
        expect(near?.zoom).toBeGreaterThan(18.5);
        expect(park?.zoom).toBeLessThan(17);
    });

    it('happyPath_aFeaturedPointIsShownAtStreetLevelAndAFeaturedShapeWhole', () => {
        expect(viewForPlace(manifest(), place({ featured: true }), CITY, WINDOW)).toMatchObject({
            zoom: 17,
            center: [26.096, expect.closeTo(44.414, 6)],
        });
        const ring = [
            [26.09, 44.41],
            [26.1, 44.41],
            [26.1, 44.42],
            [26.09, 44.41],
        ] as [number, number][];
        const shape = viewForPlace(manifest(), place({ featured: true, geometry: { type: 'Polygon', coordinates: [ring] } }), CITY, WINDOW);
        expect(shape?.center[0]).toBeCloseTo(26.095, 5);
        expect(shape?.zoom).toBeGreaterThan(14);
    });

    it('badPath_anOrdinaryPointOrAnotherPlacesPlanHasNoViewOfItsOwn', () => {
        expect(viewForPlace(manifest(planOf('other', PARK as Layer['bounds'])), place(), CITY, WINDOW)).toBeNull();
        expect(viewForPlace(manifest(planOf('park', undefined)), place(), CITY, WINDOW)).toBeNull();
    });
});

describe('viewForLayer and the free area', () => {
    it('happyPath_aTurnedMapKeepsThePlanInTheFreePart', () => {
        const area: FreeArea = { width: 800, height: 400, offset: [0, -200] };
        const layer = planOf('park', PARK as Layer['bounds']);
        const north = viewForLayer(layer, CITY, area);
        const east = viewForLayer(layer, { ...CITY, bearing: 90 }, area);
        // Up the screen is north, then east: the centre lies south of the plan, then west of it.
        expect(north?.center[1]).toBeLessThan(44.4145);
        expect(north?.center[0]).toBeCloseTo(26.09645, 5);
        expect(east?.center[0]).toBeLessThan(26.09645);
        expect(east?.center[1]).toBeCloseTo(44.4145, 4);
    });

    it('badPath_aLayerWithoutBoundsKeepsTheCamera', () => {
        expect(viewForLayer(planOf('park', undefined), CITY, WINDOW)).toBeNull();
    });

    it('happyPath_eachLayoutLeavesItsOwnPartFree', () => {
        const state = readyState();
        const size = { width: 700, height: 1000 };
        const medium = { ...state, windowClass: 'medium', compactHeight: false, dockable: false } as const;
        expect(freeArea(medium, size)).toEqual({ width: 350, height: 1000, offset: [-175, 0] });
        expect(freeArea(medium, size, true).offset).toEqual([175, 0]);
        const wide = { width: 1440, height: 900 };
        expect(freeArea({ ...medium, windowClass: 'large' }, wide)).toEqual({ width: 1040, height: 900, offset: [0, 0] });
        expect(freeArea({ ...medium, windowClass: 'extra-large' }, { width: 1920, height: 1080 }).width).toBe(1120);
    });
});
