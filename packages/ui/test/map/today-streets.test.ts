import { expect, it, vi } from 'vitest';

import { drawTodayStreets, type StreetStyle } from '../../src/map/today-streets.js';

type Layer = Parameters<StreetStyle['addLayer']>[0];

it('copies only road lines and names, retaining their source, filter and zoom limits inside an imported style', () => {
    const layers: Layer[] = [
        { id: 'motorways', 'source-layer': 'road', source: 'tiles', type: 'line', filter: ['==', 'class', 'motorway'] },
        { id: 'road-label', type: 'symbol', layout: { 'text-field': '{name}' } },
        { id: 'street-local', type: 'symbol', minzoom: 17, layout: { 'text-field': '{name}' } },
        { id: 'road-shield', type: 'symbol' },
        { id: 'water', type: 'line' },
    ];
    const original = [...layers];
    const moveLayer = vi.fn();
    const fragment: StreetStyle = {
        serialize: () => ({ layers }),
        addLayer: (layer) => layers.push(layer),
        moveLayer,
        removeLayer: (id) =>
            layers.splice(
                layers.findIndex((layer) => layer.id === id),
                1,
            ),
    };
    const map = {
        style: {
            ...fragment,
            serialize: () => ({}),
            forEachFragmentStyle: (visit: (style: StreetStyle) => void) => {
                visit(fragment);
            },
        },
        _update: vi.fn(),
    };
    drawTodayStreets(map, false);
    drawTodayStreets(map, true);
    expect(map._update).toHaveBeenCalledWith(true);
    expect(layers.slice(original.length)).toMatchObject([
        { type: 'line', source: 'tiles', paint: { 'line-color': '#ffffff' } },
        { type: 'line', slot: 'top', source: 'tiles', filter: original[0]?.['filter'] },
        { type: 'symbol', minzoom: 15, paint: { 'text-halo-width': 2 } },
        { type: 'symbol', minzoom: 17 },
    ]);
    drawTodayStreets(map, true);
    expect(moveLayer).toHaveBeenCalledTimes(4);
    drawTodayStreets(map, false);
    expect(layers).toEqual(original);
    drawTodayStreets({ _update: vi.fn() }, true);
});
