import { bboxToRecord, footprintCoverage, type BBox, type LngLat } from '@hcm/shared';

import type { FeedsPatch } from './feeds.js';
import type { SceneItem } from './model.js';

function measured(scene: SceneItem, city: BBox | undefined): SceneItem {
    const vertex = ([lng, lat]: LngLat) => ({ lat, lng });
    const ring = (scene.corners ?? scene.footprint).map(vertex);
    const coverage = city === undefined ? 0 : footprintCoverage(ring, bboxToRecord(city), { sensor: scene.sensor });
    return { ...scene, coverage };
}

function measuredLists(patch: FeedsPatch, city: BBox | undefined): FeedsPatch {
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
export function measuredFeed(notify: (patch: FeedsPatch) => void): (patch: FeedsPatch) => void {
    let previous: FeedsPatch = {};
    return (patch) => {
        previous = { ...previous, ...patch };
        const { scenes, orders, named } = previous;
        const lists =
            patch.city === undefined ? patch : { ...(scenes && { scenes }), ...(orders && { orders }), ...(named && { named }), ...patch };
        notify(measuredLists(lists, previous.city));
    };
}
