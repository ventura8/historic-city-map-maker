import type { MapboxMap } from '@hcm/ui/map';
import { expect, it, vi } from 'vitest';

import { LANDMARKS_MIN_ZOOM, showLandmarks } from '../../src/georef/landmarks.js';

it('happyPath_drawsLandmarkDotsAndNamesFromZoomThirteenOnce', () => {
    const map = { getSource: vi.fn().mockReturnValue(undefined), addSource: vi.fn(), addLayer: vi.fn<MapboxMap['addLayer']>() };
    showLandmarks(map);
    expect(map.addSource.mock.calls).toEqual([['georef-landmarks', { type: 'vector', url: 'mapbox://mapbox.mapbox-streets-v8' }]]);
    const layers = map.addLayer.mock.calls.map(([layer]) => layer);
    expect(layers.map((layer) => [layer['id'], layer['type'], layer['source-layer'], layer['minzoom']])).toEqual([
        ['georef-landmarks-dots', 'circle', 'poi_label', LANDMARKS_MIN_ZOOM],
        ['georef-landmarks-names', 'symbol', 'poi_label', LANDMARKS_MIN_ZOOM],
    ]);
    expect(LANDMARKS_MIN_ZOOM).toBeLessThanOrEqual(14);
    expect(JSON.stringify(layers[0]?.['filter'])).toContain('religious-christian');
    expect(JSON.stringify(layers[0]?.['filter'])).toContain('museum');
});

it('badPath_aSecondCallOnTheSameMapAddsNothing', () => {
    const map = { getSource: vi.fn().mockReturnValue({}), addSource: vi.fn(), addLayer: vi.fn<MapboxMap['addLayer']>() };
    showLandmarks(map);
    showLandmarks(null);
    expect([map.addSource.mock.calls.length, map.addLayer.mock.calls.length]).toEqual([0, 0]);
});
