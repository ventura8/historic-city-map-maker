/**
 * The city guard's shared table: `pipeline/tests/contracts/city-area.json` holds the rows the pipeline's `lands_in_city` with
 * `CityArea` (pytest, `test_placing_city_area.py`) and `landsInCity` here must answer alike, so the admin never shows as fine a
 * placement the pipeline refuses.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import type { BBox } from '../../src/geo/bbox.js';
import type { LngLat } from '../../src/geo/math.js';
import { landsInCity, outsideDistanceKm } from '../../src/schemas/autogcp.js';

interface Row {
    readonly name: string;
    readonly city: {
        readonly bounds: { readonly west: number; readonly south: number; readonly east: number; readonly north: number };
        readonly center?: { readonly lat: number; readonly lng: number };
    };
    readonly footprint: readonly [number, number, number, number];
    readonly lands: boolean;
}

const TABLE = resolve(import.meta.dirname, '../../../../pipeline/tests/contracts/city-area.json');
const ROWS = (JSON.parse(readFileSync(TABLE, 'utf8')) as { readonly cases: readonly Row[] }).cases;

describe('landsInCity, the shared table of the pipeline', () => {
    it.each(ROWS)('happyPath_answersAsThePipelineDoes: $name @S-P20-HAPPY-CITY-AREA-TWIN', ({ city, footprint, lands }) => {
        const { west, south, east, north } = city.bounds;
        const bounds: BBox = [
            [west, south],
            [east, north],
        ];
        const center: LngLat | undefined = city.center === undefined ? undefined : [city.center.lng, city.center.lat];
        const placed: BBox = [
            [footprint[0], footprint[1]],
            [footprint[2], footprint[3]],
        ];

        expect(landsInCity(placed, bounds, center)).toBe(lands);
        expect(outsideDistanceKm(placed, bounds, center) === null).toBe(lands);
    });

    it('badPath_aPlanNearBufteaLiesOutsideBucharestsAreaThoughItsBoundsHoldIt @S-P20-BAD-CITY-AREA-TWIN', () => {
        const bounds: BBox = [
            [25.72, 44.15],
            [26.55, 44.74],
        ];
        const buftea: BBox = [
            [25.92, 44.54],
            [25.98, 44.6],
        ];

        expect(landsInCity(buftea, bounds, [26.085298, 44.427037])).toBe(false);
    });
});
