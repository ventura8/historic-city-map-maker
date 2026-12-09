import type { Geometry } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import {
    anchorOf,
    distanceBetween,
    DUPLICATE_RADIUS_M,
    editDistance,
    findDuplicatePlace,
    namesSimilar,
    normalizeName,
    stringsSimilar,
} from '../../src/pois/duplicates.js';
import type { PoiItem, PoiValue } from '../../src/pois/model.js';

const SPOT: Geometry = { type: 'Point', coordinates: [26.0963, 44.4358] };
const NEARBY: Geometry = { type: 'Point', coordinates: [26.0964, 44.4359] };
const FAR: Geometry = { type: 'Point', coordinates: [26.105, 44.44] };

function makeValue(overrides: Partial<PoiValue> = {}): PoiValue {
    return {
        category: 'eq-1977',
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
    const geometry = value.geometry ?? SPOT;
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
        geometry,
        value,
    };
}

describe('normalizeName and editDistance', () => {
    it('strips diacritics, punctuation and case', () => {
        expect(normalizeName('Hotel Dunărea — București!')).toBe('hotel dunarea bucuresti');
    });

    it('computes edit distance', () => {
        expect(editDistance('hotel dunarea', 'hotel dunarea')).toBe(0);
        expect(editDistance('hotel dunarea', 'hotel dunare')).toBe(1);
    });
});

describe('stringsSimilar and namesSimilar', () => {
    it('matches exact and fuzzy names, rejects empty and short dissimilar names', () => {
        expect(stringsSimilar('Hotel Dunărea', 'hotel dunarea')).toBe(true);
        expect(stringsSimilar('Hotel Dunărea', 'Hotel Dunarea Nou')).toBe(false);
        expect(stringsSimilar('Hotel Dunărea', 'Hotel Dunare')).toBe(true);
        expect(stringsSimilar('', 'Hotel')).toBe(false);
        expect(stringsSimilar('Str A', 'Str B')).toBe(false);
    });

    it('matches on Romanian or English title', () => {
        expect(namesSimilar({ ro: 'Alt nume', en: 'Dunarea Hotel' }, { ro: 'Altceva', en: 'Dunarea Hotel' })).toBe(true);
        expect(namesSimilar({ ro: 'Alt nume' }, { ro: 'Altceva', en: 'Dunarea Hotel' })).toBe(false);
    });
});

describe('anchorOf and distanceBetween', () => {
    it('computes anchor for Point, LineString and Polygon', () => {
        expect(anchorOf(SPOT)).toEqual([26.0963, 44.4358]);
        const line: Geometry = {
            type: 'LineString',
            coordinates: [
                [26.0, 44.0],
                [26.2, 44.2],
            ],
        };
        expect(anchorOf(line)).toEqual([26.1, 44.1]);
        const poly: Geometry = {
            type: 'Polygon',
            coordinates: [
                [
                    [26.0, 44.0],
                    [26.2, 44.0],
                    [26.2, 44.2],
                    [26.0, 44.2],
                    [26.0, 44.0],
                ],
            ],
        };
        const [lng, lat] = anchorOf(poly);
        expect(lng).toBeCloseTo(26.1, 9);
        expect(lat).toBeCloseTo(44.1, 9);
        expect(distanceBetween(SPOT, NEARBY)).toBeLessThanOrEqual(DUPLICATE_RADIUS_M);
        expect(distanceBetween(SPOT, FAR)).toBeGreaterThan(DUPLICATE_RADIUS_M);
    });
});

describe('findDuplicatePlace', () => {
    it('returns the closest matching place within 50 m and skips self or null geometry', () => {
        const existing = makeItem('p-1940', { category: 'eq-1940', geometry: NEARBY, title: { ro: 'Hotel Dunărea' } });
        const exact = makeItem('p-exact', { category: 'eq-1940', geometry: SPOT, title: { ro: 'Hotel Dunarea' } });
        const far = makeItem('p-far', { category: 'eq-1940', geometry: FAR, title: { ro: 'Hotel Dunărea' } });

        expect(findDuplicatePlace('p-new', makeValue({ geometry: null }), [existing])).toBeNull();
        expect(findDuplicatePlace('p-1940', makeValue(), [existing, far])).toBeNull();

        const match = findDuplicatePlace('p-new', makeValue(), [existing, exact, far]);
        expect(match?.id).toBe('p-exact');
        expect(match?.distanceM).toBe(0);
    });
});

describe('findDuplicatePlace edges', () => {
    it('keeps the nearer match when a farther one follows it, and anchors a one-point or empty ring', () => {
        const exact = makeItem('p-exact', { geometry: SPOT, title: { ro: 'Hotel Dunarea' } });
        const near = makeItem('p-near', { geometry: NEARBY, title: { ro: 'Hotel Dunărea' } });
        expect(findDuplicatePlace('p-new', makeValue(), [exact, near])?.id).toBe('p-exact');

        const onePoint: Geometry = { type: 'Polygon', coordinates: [[[26.0963, 44.4358]]] };
        expect(anchorOf(onePoint)).toEqual([26.0963, 44.4358]);
        const empty: Geometry = { type: 'Polygon', coordinates: [] };
        expect(anchorOf(empty)).toHaveLength(2);
    });
});
