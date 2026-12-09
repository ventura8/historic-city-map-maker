/**
 * Duplicate place detection: warns before saving a place when another place with the same or very similar name lies
 * within 50 m, so the admin can open it or merge into it instead of creating two entries at the same spot.
 */
import { distanceMeters, type Geometry, type LngLat } from '@hcm/shared';

import type { PoiItem, PoiText, PoiValue } from './model.js';

/** Maximum distance in metres between two places to be considered at the same spot. */
export const DUPLICATE_RADIUS_M = 50;

/** Minimum normalized name length before fuzzy matching (Levenshtein) is allowed. */
const MIN_FUZZY_LENGTH = 5;
/** At most this share of the longer name may differ (one letter in 7 to 13, two in 14 to 19). */
const FUZZY_SHARE = 0.15;

export interface DuplicatePlace {
    readonly id: string;
    readonly title: PoiText;
    readonly category: string;
    readonly distanceM: number;
}

/** Normalizes a place name for comparison: strips diacritics, lowercases, collapses punctuation/whitespace. */
export function normalizeName(text: string): string {
    return text
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLocaleLowerCase('en')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

/** Reads an index from a row, defaulting to 0 when absent. */
function at(row: readonly number[], index: number): number {
    return row[index] ?? 0;
}

/** One row step of the Levenshtein distance between `a` and `b`. */
function nextRow(prev: readonly number[], charA: string, b: string): number[] {
    const curr: number[] = [at(prev, 0) + 1];
    for (let j = 1; j <= b.length; j += 1) {
        const cost = charA === b[j - 1] ? 0 : 1;
        curr.push(Math.min(at(prev, j) + 1, at(curr, j - 1) + 1, at(prev, j - 1) + cost));
    }
    return curr;
}

/** Edit distance between two normalized strings. */
export function editDistance(a: string, b: string): number {
    let row = Array.from({ length: b.length + 1 }, (_, index) => index);
    for (const char of a) {
        row = nextRow(row, char, b);
    }
    return at(row, b.length);
}

/** True when two non-empty, different normalized strings are within the fuzzy edit-distance threshold. */
function fuzzyMatch(na: string, nb: string): boolean {
    const maxLen = Math.max(na.length, nb.length);
    return maxLen >= MIN_FUZZY_LENGTH && editDistance(na, nb) <= Math.floor(maxLen * FUZZY_SHARE);
}

/** True when two single-language strings are identical or very similar after normalization. */
export function stringsSimilar(a: string, b: string): boolean {
    const na = normalizeName(a);
    const nb = normalizeName(b);
    if (na === '' || nb === '') {
        return false;
    }
    return na === nb || fuzzyMatch(na, nb);
}

/** True when two place titles share the same or a very similar name in Romanian or English. */
export function namesSimilar(a: PoiText, b: PoiText): boolean {
    if (stringsSimilar(a.ro, b.ro)) {
        return true;
    }
    return a.en !== undefined && b.en !== undefined && stringsSimilar(a.en, b.en);
}

/** Arithmetic mean of a non-empty list of `[lng, lat]` positions. */
function meanPosition(points: readonly LngLat[]): LngLat {
    let lng = 0;
    let lat = 0;
    for (const point of points) {
        lng += point[0];
        lat += point[1];
    }
    return [lng / points.length, lat / points.length];
}

/** Representative `[lng, lat]` point of a geometry for proximity checks. */
export function anchorOf(geometry: Geometry): LngLat {
    if (geometry.type === 'Point') {
        return geometry.coordinates;
    }
    if (geometry.type === 'LineString') {
        return meanPosition(geometry.coordinates);
    }
    const ring = geometry.coordinates[0] ?? [];
    const open = ring.length > 1 ? ring.slice(0, -1) : ring;
    return meanPosition(open);
}

/** Distance in metres between two geometries' anchors, rounded to the nearest metre. */
export function distanceBetween(a: Geometry, b: Geometry): number {
    return Math.round(distanceMeters(anchorOf(a), anchorOf(b)));
}

/** Converts a candidate place into a `DuplicatePlace` when it matches by name and lies within `DUPLICATE_RADIUS_M`. */
function matchOf(id: string, value: PoiValue, geometry: Geometry, place: PoiItem): DuplicatePlace | null {
    if (place.id === id || !namesSimilar(value.title, place.title)) {
        return null;
    }
    const distanceM = distanceBetween(geometry, place.geometry);
    return distanceM <= DUPLICATE_RADIUS_M ? { id: place.id, title: place.title, category: place.category, distanceM } : null;
}

/** Finds the closest other place with the same or very similar name within `DUPLICATE_RADIUS_M`, or null. */
export function findDuplicatePlace(id: string, value: PoiValue, places: readonly PoiItem[]): DuplicatePlace | null {
    const geometry = value.geometry;
    if (geometry === null) {
        return null;
    }
    const matches = places.map((place) => matchOf(id, value, geometry, place)).filter((match) => match !== null);
    return matches.reduce<DuplicatePlace | null>((best, item) => (best === null || item.distanceM < best.distanceM ? item : best), null);
}
