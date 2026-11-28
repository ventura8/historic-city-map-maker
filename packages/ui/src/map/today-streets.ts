/** Duplicate roads inside their owning style so imported sources and label expressions keep their scope. */
interface RoadLayer extends Readonly<Record<string, unknown>> {
    readonly id: string;
    readonly type: string;
    readonly 'source-layer'?: string;
    readonly layout?: Readonly<Record<string, unknown>>;
    readonly minzoom?: number;
}

export interface StreetStyle {
    readonly scope?: string;
    mergeLayers?(): void;
    serialize(): { readonly layers?: readonly RoadLayer[] };
    addLayer(layer: RoadLayer): unknown;
    removeLayer(id: string): unknown;
    moveLayer(id: string): unknown;
    forEachFragmentStyle?(visit: (fragment: StreetStyle) => void): void;
}

const PREFIX = 'hcm-today-street-';

function isRoad(layer: RoadLayer): boolean {
    const family = /^(road|street|transportation)(?:$|[-_])/;
    return !layer.id.startsWith(PREFIX) && (family.test(layer.id) || family.test(layer['source-layer'] ?? ''));
}

function hasRoadName(layer: RoadLayer): boolean {
    return layer.type === 'symbol' && Boolean(layer.layout?.['text-field']);
}

function copies(layer: RoadLayer): RoadLayer[] {
    const id = PREFIX + layer.id;
    const base = { ...layer, slot: 'top', layout: { ...layer.layout, visibility: 'visible' } };
    if (layer.type === 'line') {
        return [
            { ...base, id: id + '-casing', paint: { 'line-color': '#ffffff', 'line-width': 4 } },
            { ...base, id, paint: { 'line-color': '#253544', 'line-width': 2 } },
        ];
    }
    if (!hasRoadName(layer)) {
        return [];
    }
    return [
        {
            ...base,
            id,
            minzoom: Math.max(15, layer.minzoom ?? 0),
            paint: { 'text-color': '#182632', 'text-halo-color': '#ffffff', 'text-halo-width': 2 },
        },
    ];
}

function addRoadCopies(style: StreetStyle, layers: readonly RoadLayer[]): void {
    for (const layer of layers.filter(isRoad).flatMap(copies)) {
        style.addLayer(layer);
    }
}

function draw(style: StreetStyle, visible: boolean): void {
    const layers = style.serialize().layers ?? [];
    const existing = layers.filter((layer) => layer.id.startsWith(PREFIX));
    if (existing.length === 0 && visible) {
        addRoadCopies(style, layers);
        return;
    }
    const action = visible ? 'moveLayer' : 'removeLayer';
    existing.forEach(({ id }) => {
        style[action](id);
    });
}

interface StreetsMap {
    readonly style?: StreetStyle;
    _update?(styleDirty: boolean): unknown;
}

function fragmentStyles(style: StreetStyle): Set<StreetStyle> {
    const styles = new Set([style]);
    style.forEachFragmentStyle?.((fragment) => styles.add(fragment));
    return styles;
}

export function drawTodayStreets(map: StreetsMap, visible: boolean): void {
    const style = map.style;
    if (!style) {
        return;
    }
    for (const fragment of fragmentStyles(style)) {
        draw(fragment, visible);
    }
    style.mergeLayers?.();
    map._update?.(true);
}
