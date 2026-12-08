import type { Logger, MapView, UiLocale } from '@hcm/shared';

import type { MapStatus } from '../layers/map-session.js';
import type { AdminMapFactory } from '../map/factory.js';
import type { GeoPosition } from './pairs.js';

export interface GeorefMapDeps {
    readonly maps: AdminMapFactory | null;
    readonly locale: () => UiLocale;
    readonly log: Logger;
    readonly status: (status: MapStatus) => void;
    /** A click on the map (the place of the next pair while adding). */
    readonly clicked: (geo: GeoPosition) => void;
    /** A pair's place was dragged (once the drag ends). */
    readonly moved: (id: string, geo: GeoPosition) => void;
    /** A pair's point was selected on the map (null: none). */
    readonly selected: (id: string | null) => void;
    /** The map's camera moved (the linked views). */
    readonly viewed: (view: MapView) => void;
    /** The map is made and shows `view` (the linked views' camera before the owner's first move). */
    readonly shown: (view: MapView) => void;
}

/** Coordinates passed to `goTo` / `goToPlace`: `[lng, lat]` tuple or `{ lat, lon | lng }` (numbers or numeric strings). */
export type PlaceTarget =
    | readonly [number | string, number | string]
    | { readonly lat: number | string; readonly lon: number | string }
    | { readonly lat: number | string; readonly lng: number | string };

function rawCoords(target: PlaceTarget): readonly [number | string, number | string] {
    if ('lat' in target) {
        return ['lon' in target ? target.lon : target.lng, target.lat];
    }
    return target;
}

function finiteNumber(value: number | string): number {
    if (typeof value === 'string' && value.trim() === '') {
        return Number.NaN;
    }
    return Number(value);
}

/** Coerces a `PlaceTarget` to finite `[lng, lat]` numbers, or `null` when either coordinate is missing or non-finite. */
export function parsePlaceCenter(target: PlaceTarget): readonly [number, number] | null {
    const [rawLng, rawLat] = rawCoords(target);
    const lng = finiteNumber(rawLng);
    const lat = finiteNumber(rawLat);
    return Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : null;
}
