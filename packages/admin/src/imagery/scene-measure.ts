import { bboxToRecord, footprintCoverage, type BBox, type LngLat } from '@hcm/shared';

import type { SceneItem } from './model.js';

/** The part of the feeds' patch this module reads (structural: `feeds.ts` imports this module). */
interface SceneLists {
    readonly city?: BBox;
    readonly scenes?: { readonly items: readonly SceneItem[] };
    readonly orders?: { readonly items: readonly SceneItem[] };
    readonly named?: { readonly scene?: SceneItem | null };
}

function measured(scene: SceneItem, city: BBox | undefined): SceneItem {
    const vertex = ([lng, lat]: LngLat) => ({ lat, lng });
    const ring = (scene.corners ?? scene.footprint).map(vertex);
    const coverage = city === undefined ? 0 : footprintCoverage(ring, bboxToRecord(city), { sensor: scene.sensor });
    return { ...scene, coverage };
}

function measuredLists<P extends SceneLists>(patch: P, city: BBox | undefined): P {
    const map = (scene: SceneItem): SceneItem => measured(scene, city);
    const { scenes, orders, named } = patch;
    return {
        ...patch,
        ...(scenes && { scenes: { ...scenes, items: scenes.items.map(map) } }),
        ...(orders && { orders: { ...orders, items: orders.items.map(map) } }),
        ...(named && { named: { ...named, scene: named.scene && map(named.scene) } }),
    };
}

/** The city and scenes arrive independently. Re-measure every loaded list when the bounds change. */
export function measuredFeed<P extends SceneLists>(notify: (patch: P) => void): (patch: P) => void {
    let previous = {} as P;
    return (patch) => {
        previous = { ...previous, ...patch };
        const { scenes, orders, named } = previous;
        const lists: P =
            patch.city === undefined ? patch : { ...(scenes && { scenes }), ...(orders && { orders }), ...(named && { named }), ...patch };
        notify(measuredLists(lists, previous.city));
    };
}
