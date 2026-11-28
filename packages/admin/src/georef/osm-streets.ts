import type { MapboxMap } from '@hcm/ui/map';

const SOURCE = 'georef-osm';
const LAYERS = [
    { id: 'georef-osm-streets', type: 'line', 'source-layer': 'road', paint: { 'line-color': '#cc5500', 'line-width': 2 } },
    { id: 'georef-osm-rivers', type: 'line', 'source-layer': 'waterway', paint: { 'line-color': '#007bbb', 'line-width': 3 } },
    {
        id: 'georef-osm-churches',
        type: 'circle',
        'source-layer': 'poi_label',
        filter: ['==', ['get', 'maki'], 'religious-christian'],
        paint: { 'circle-color': '#733795', 'circle-radius': 5, 'circle-stroke-width': 1, 'circle-stroke-color': '#ffffff' },
    },
] as const;

type StreetsMap = Pick<MapboxMap, 'addSource' | 'addLayer' | 'removeLayer' | 'removeSource' | 'getSource'>;

/** The reference pictures use the middle slot. Draw the landmarks above them on the same map. */
export function showOsmStreets(map: StreetsMap, visible: boolean): void {
    if (Boolean(map.getSource(SOURCE)) === visible) {
        return;
    }
    if (visible) {
        map.addSource(SOURCE, { type: 'vector', url: 'mapbox://mapbox.mapbox-streets-v8' });
        for (const layer of LAYERS) {
            map.addLayer({ ...layer, source: SOURCE, slot: 'top' });
        }
    } else {
        for (const layer of LAYERS) {
            map.removeLayer(layer.id);
        }
        map.removeSource(SOURCE);
    }
}
