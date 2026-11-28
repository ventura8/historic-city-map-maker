import type { MapboxMap } from '@hcm/ui/map';
import { expect, it, vi } from 'vitest';

import { showOsmStreets } from '../../src/georef/osm-streets.js';

it('draws streets, waterways and Christian landmarks once and removes their shared source last', () => {
    const map = {
        getSource: vi.fn().mockReturnValue(undefined),
        addSource: vi.fn(),
        addLayer: vi.fn<MapboxMap['addLayer']>(),
        removeLayer: vi.fn(),
        removeSource: vi.fn(),
    };
    showOsmStreets(map, false);
    showOsmStreets(map, true);
    map.getSource.mockReturnValue({});
    showOsmStreets(map, true);
    expect(map.addSource.mock.calls).toEqual([['georef-osm', { type: 'vector', url: 'mapbox://mapbox.mapbox-streets-v8' }]]);
    expect(map.addLayer.mock.calls.map(([layer]) => layer['source-layer'])).toEqual(['road', 'waterway', 'poi_label']);
    expect(map.addLayer.mock.calls[2]?.[0]).toMatchObject({ filter: ['==', ['get', 'maki'], 'religious-christian'] });
    showOsmStreets(map, false);
    expect(map.removeLayer.mock.calls).toEqual(map.addLayer.mock.calls.map(([layer]) => [layer['id']]));
    expect(map.removeSource).toHaveBeenCalledExactlyOnceWith('georef-osm');
    expect(map.removeLayer.mock.invocationCallOrder.at(-1)).toBeLessThan(map.removeSource.mock.invocationCallOrder[0] ?? 0);
});
