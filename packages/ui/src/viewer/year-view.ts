/**
 * A chosen year is never empty on screen (the owner, 2026-11-22: "I can select 1945 but it shows nothing"): when none of
 * the year's layers covers the view's centre, the camera moves to the union of their bounds. A layer without bounds is
 * taken to cover the whole city, so a year with one leaves the camera alone.
 */
import { geometryPositions, isFeaturedPoi, timelineLayers, type Layer, type Manifest, type MapView, type Poi } from '@hcm/shared';

import { union, viewAt, viewOfBox, type Box, type FreeArea } from './fit-view.js';

/** A featured place that is one point with no plan: its street and the buildings around it. */
const POINT_ZOOM = 17;
const MIN_ZOOM = 10;

function covers(box: Box, [lng, lat]: readonly [number, number]): boolean {
    return lng >= box[0][0] && lng <= box[1][0] && lat >= box[0][1] && lat <= box[1][1];
}

/** The bounds of `year`'s layers; null when there is no such layer or one has no bounds (it covers the city). */
function yearBoxes(manifest: Manifest | null, year: number | null): readonly Box[] | null {
    const layers = timelineLayers(manifest).filter((layer) => layer.year === year);
    const boxes = layers.flatMap((layer) => (layer.bounds === undefined ? [] : [layer.bounds as Box]));
    return boxes.length === 0 || boxes.length < layers.length ? null : boxes;
}

/**
 * Where to move for `year`: the centre and zoom of its layers' bounds when none covers `view`'s centre; null to stay
 * (no manifest, today, no layer that year, a layer without bounds, or one already in view).
 */
export function viewForYear(manifest: Manifest | null, year: number | null, view: MapView, area: FreeArea): MapView | null {
    const boxes = yearBoxes(manifest, year);
    if (boxes === null || boxes.some((box) => covers(box, view.center))) {
        return null;
    }
    return viewOfBox(union(boxes), view, area, Math.max(view.zoom, MIN_ZOOM));
}

/**
 * A place's map (M17 §12): the view that fits `layer`'s bounds in `area`, never zoomed out past 10 nor in past the
 * layer's own `maxzoom`; null for a layer without bounds (it covers the city).
 */
export function viewForLayer(layer: Layer, view: MapView, area: FreeArea): MapView | null {
    return layer.bounds === undefined ? null : viewOfBox(layer.bounds, view, area, layer.maxzoom);
}

/** The box of a place's own shape: none for a point. */
function shapeBoxes({ geometry }: Poi): readonly Box[] {
    const points = geometryPositions(geometry);
    return points.length < 2 ? [] : [union(points.map((point) => [point, point]))];
}

/** The boxes of every plan of a place. */
function planBoxes(manifest: Manifest, placeId: string): readonly Box[] {
    const plans = manifest.layers.filter((layer) => layer.placeIds?.includes(placeId) === true);
    return plans.flatMap((layer) => (layer.bounds === undefined ? [] : [layer.bounds as Box]));
}

/**
 * A place shown with its plans (the owner, 2027-01-02): its shape and every plan of it, whole in `area`, whatever the zoom
 * was; a point without plans at street level. Null for an ordinary place without plans: the search's own zoom serves it.
 */
export function viewForPlace(manifest: Manifest, poi: Poi, view: MapView, area: FreeArea): MapView | null {
    const plans = planBoxes(manifest, poi.id);
    if (plans.length === 0 && !isFeaturedPoi(poi)) {
        return null;
    }
    const boxes = [...shapeBoxes(poi), ...plans];
    const { maxZoom } = manifest.city;
    if (boxes.length === 0) {
        return viewAt(geometryPositions(poi.geometry)[0] ?? view.center, Math.min(POINT_ZOOM, maxZoom), view, area);
    }
    return viewOfBox(union(boxes), view, area, maxZoom);
}
