/**
 * The camera that shows a box whole: its width and its height fit in the part of the map an open page leaves free (a
 * bottom sheet's upper half, what a side sheet does not cover, the map beside a docked pane), in the middle of it. Until
 * 2027-01-02 only the window's width counted, so a tall plan was cut off at both ends, and a featured place was always
 * shown at zoom 16: a building a dot, a park too large.
 */
import type { MapView } from '@hcm/shared';

import { layoutFor } from './layout.js';
import type { ViewerState } from './store-port.js';

export type Box = readonly [readonly [number, number], readonly [number, number]];

/** The part of the map left free, CSS px, and how far its middle lies from the map's (`offset`: right, down). */
export interface FreeArea {
    readonly width: number;
    readonly height: number;
    readonly offset: readonly [number, number];
}

interface WindowBox {
    readonly width: number;
    readonly height: number;
}

/** The share of the free area a fitted box takes at most: the rest is a margin, and room for the controls on the map. */
const FIT_SHARE = 0.8;
const TILE_SIZE = 512;
const MIN_ZOOM = 10;
/** About a details pane's width (viewer-styles.ts: 360 to 412 px). */
const PANE = 400;

/**
 * What an open page leaves of a window: a bottom sheet its upper half; a modal side sheet lies over the map's end, so the
 * middle moves away from it; docked panes take their own columns, so the map's middle stays its middle.
 */
export function freeArea(
    state: Pick<ViewerState, 'windowClass' | 'compactHeight' | 'dockable'>,
    { width, height }: WindowBox,
    rtl = false,
): FreeArea {
    const { sheetMode, layersDocked } = layoutFor(state.windowClass, state.compactHeight, state.dockable);
    if (sheetMode === 'bottom') {
        return { width, height: height / 2, offset: [0, -height / 4] };
    }
    const pane = Math.min(PANE, width / 2);
    if (sheetMode === 'side') {
        return { width: width - pane, height, offset: [awayFromTheEnd(pane / 2, rtl), 0] };
    }
    const panes = layersDocked ? 2 : 1;
    return { width: width - pane * panes, height, offset: [0, 0] };
}

/** `distance` px away from the end edge: left, or right in a right-to-left language. */
function awayFromTheEnd(distance: number, rtl: boolean): number {
    return rtl ? distance : -distance;
}

/** The latitude as a share of the Web Mercator world, 0 at the top. */
function mercatorY(lat: number): number {
    const sine = Math.sin((lat * Math.PI) / 180);
    return 0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI);
}

function latitudeOf(y: number): number {
    return (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
}

/** The zoom at which `box` fits `area`, to a tenth, never below 10 nor above `maxZoom`. */
function fitZoom(box: Box, area: FreeArea, maxZoom: number): number {
    const across = Math.max((box[1][0] - box[0][0]) / 360, 1e-9);
    const down = Math.max(mercatorY(box[0][1]) - mercatorY(box[1][1]), 1e-9);
    const zoom = Math.log2((Math.min(area.width / across, area.height / down) * FIT_SHARE) / TILE_SIZE);
    return Math.min(maxZoom, Math.max(MIN_ZOOM, Math.floor(zoom * 10) / 10));
}

/** The map's centre that puts `point` `offset` px from the middle of a map at `zoom`, turned by `bearing`. */
function centerFor(point: readonly [number, number], zoom: number, bearing: number, [right, down]: FreeArea['offset']): [number, number] {
    const world = TILE_SIZE * 2 ** zoom;
    const turn = (bearing * Math.PI) / 180;
    const east = (right * Math.cos(turn) - down * Math.sin(turn)) / world;
    const south = (right * Math.sin(turn) + down * Math.cos(turn)) / world;
    return [point[0] - east * 360, latitudeOf(mercatorY(point[1]) - south)];
}

/** `view` moved to show `point` at `zoom` in the middle of `area`. */
export function viewAt(point: readonly [number, number], zoom: number, view: MapView, area: FreeArea): MapView {
    return { ...view, center: centerFor(point, zoom, view.bearing, area.offset), zoom };
}

/** `view` moved to show `box` whole in the middle of `area`. */
export function viewOfBox(box: Box, view: MapView, area: FreeArea, maxZoom: number): MapView {
    const middle = [(box[0][0] + box[1][0]) / 2, latitudeOf((mercatorY(box[0][1]) + mercatorY(box[1][1])) / 2)] as const;
    return viewAt(middle, fitZoom(box, area, maxZoom), view, area);
}

export function union(boxes: readonly Box[]): Box {
    const west = Math.min(...boxes.map((box) => box[0][0]));
    const south = Math.min(...boxes.map((box) => box[0][1]));
    const east = Math.max(...boxes.map((box) => box[1][0]));
    const north = Math.max(...boxes.map((box) => box[1][1]));
    return [
        [west, south],
        [east, north],
    ];
}
