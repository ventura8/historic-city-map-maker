/**
 * The reference map's landmarks (the owner, 2026-12-02): Standard names churches and landmarks only from zoom 17, too close to
 * find them while placing points on an old plan. The georeferencer's map draws places of worship, monuments, palaces and
 * museums itself, a dot and the name, from zoom 13, above the reference pictures (OpenStreetMap data through Mapbox Streets v8).
 */
import type { MapboxMap } from '@hcm/ui/map';

const SOURCE = 'georef-landmarks';
/** Where the names come in: a city's churches and palaces, before its streets. */
export const LANDMARKS_MIN_ZOOM = 13;
const LANDMARK_MAKI = [
    'religious-christian',
    'religious-jewish',
    'religious-muslim',
    'religious-buddhist',
    'place-of-worship',
    'monument',
    'museum',
    'castle',
    'town-hall',
    'landmark',
];
const LANDMARK_CLASSES = ['religion', 'historic', 'landmark'];
const FILTER = ['any', ['match', ['get', 'maki'], LANDMARK_MAKI, true, false], ['match', ['get', 'class'], LANDMARK_CLASSES, true, false]];
const COLOR = '#733795';
const LAYERS = [
    {
        id: 'georef-landmarks-dots',
        type: 'circle',
        paint: { 'circle-color': COLOR, 'circle-radius': 4, 'circle-stroke-width': 1, 'circle-stroke-color': '#ffffff' },
    },
    {
        id: 'georef-landmarks-names',
        type: 'symbol',
        layout: {
            'text-field': ['coalesce', ['get', 'name'], ''],
            'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'],
            'text-size': 12,
            'text-anchor': 'top',
            'text-offset': [0, 0.6],
            'text-optional': true,
        },
        paint: { 'text-color': COLOR, 'text-halo-color': '#ffffff', 'text-halo-width': 1.5 },
    },
] as const;

type LandmarksMap = Pick<MapboxMap, 'addSource' | 'addLayer' | 'getSource'>;

/** Adds the landmarks once to the georeferencer's map (a second call on the same map, or no Mapbox map, does nothing). */
export function showLandmarks(map: LandmarksMap | null): void {
    if (map === null || map.getSource(SOURCE)) {
        return;
    }
    map.addSource(SOURCE, { type: 'vector', url: 'mapbox://mapbox.mapbox-streets-v8' });
    for (const layer of LAYERS) {
        map.addLayer({ ...layer, source: SOURCE, 'source-layer': 'poi_label', filter: FILTER, minzoom: LANDMARKS_MIN_ZOOM, slot: 'top' });
    }
}
