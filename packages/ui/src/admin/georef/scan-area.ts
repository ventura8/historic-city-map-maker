/**
 * The scan pane's Map area (`./hcm-scan-viewer.ts`, `docs/research/M3-interfaces.md` §10.4): the rectangle of the scan that is the map,
 * drawn over it with everything outside dimmed, and the rectangle a drag from one scan pixel to another makes.
 */
import { emit } from '../../components/internal.js';
import { paneToScan, scanToPane, type Point, type ScanView } from './scan-view.js';

/** A rectangle of the scan, in full-resolution scan pixels. */
export interface ScanArea {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
}

/** What is painted: the area, the view it is seen through, the colour of its edge. */
export interface AreaScene {
    readonly area: ScanArea;
    readonly view: ScanView;
    readonly previewScale: number;
    readonly edge: string;
}

/** The rectangle between two scan pixels, in order. */
export function areaBetween(from: Point, to: Point): ScanArea {
    return {
        left: Math.min(from.x, to.x),
        top: Math.min(from.y, to.y),
        right: Math.max(from.x, to.x),
        bottom: Math.max(from.y, to.y),
    };
}

/** The four corners of the area as pane points (the view may turn the scan), clockwise from the top left. */
function corners(scene: AreaScene): readonly Point[] {
    const { area, view, previewScale } = scene;
    return [
        { x: area.left, y: area.top },
        { x: area.right, y: area.top },
        { x: area.right, y: area.bottom },
        { x: area.left, y: area.bottom },
    ].map((corner) => scanToPane(view, corner, previewScale));
}

/** Dims the pane outside the area and outlines the area (a solid line over a dashed one, so it reads on a dark or a pale scan). */
export function paintArea(context: CanvasRenderingContext2D, scene: AreaScene): void {
    const { clientWidth, clientHeight } = context.canvas;
    context.beginPath();
    context.rect(0, 0, clientWidth, clientHeight);
    for (const [index, corner] of corners(scene).entries()) {
        context[index === 0 ? 'moveTo' : 'lineTo'](corner.x, corner.y);
    }
    context.closePath();
    context.fillStyle = 'rgba(0, 0, 0, 0.45)';
    context.fill('evenodd');
    context.lineWidth = 3;
    context.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    context.stroke();
    context.lineWidth = 1.5;
    context.setLineDash([6, 4]);
    context.strokeStyle = scene.edge;
    context.stroke();
    context.setLineDash([]);
}

/** What the area helpers read of a pointer's press (`./scan-input.ts` `Gesture`). */
interface Press {
    readonly start: Point;
    readonly view: ScanView;
    readonly marker: unknown;
    readonly moved: boolean;
    readonly last: Point;
    readonly drawing?: boolean;
}

/** The Map area tool is open and the press is a plain one (Ctrl turns the scan, Shift pans it): the drag draws. */
export function drawsArea(areaMode: boolean, keys: { readonly ctrlKey: boolean; readonly shiftKey: boolean }): boolean {
    return areaMode && !keys.ctrlKey && !keys.shiftKey;
}

/** The press may take a pair: pairs being added, a turn or a rectangle being drawn take it instead. */
export function takesMarker(adding: boolean, drawing: boolean, ctrlKey: boolean): boolean {
    return !(adding || drawing || ctrlKey);
}

/** The drag pans the view (not a pair's drag, not a rectangle). */
export function pansView(gesture: Press): boolean {
    return gesture.moved && gesture.marker === null && gesture.drawing !== true;
}

/** The rectangle a Map area drag is at now (null: no such drag, or it has not moved). */
export function draggedArea(gesture: Press | null, view: ScanView, previewScale: number): ScanArea | null {
    if (gesture?.drawing !== true || !gesture.moved) {
        return null;
    }
    return areaBetween(paneToScan(view, gesture.start, previewScale), paneToScan(view, gesture.last, previewScale));
}

/** The rectangle a Map area drag made when released at the scan pixel `end` (null: it was a click). */
export function releasedArea(gesture: Press, end: Point, previewScale: number): ScanArea | null {
    return gesture.moved ? areaBetween(paneToScan(gesture.view, gesture.start, previewScale), end) : null;
}

/** Says the rectangle a Map area drag made (`hcm-area`); nothing for a click (null). */
export function emitArea(viewer: HTMLElement, area: ScanArea | null): void {
    if (area !== null) {
        emit(viewer, 'hcm-area', { area });
    }
}
