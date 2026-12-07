/**
 * What `<hcm-scan-viewer>` (`./hcm-scan-viewer.ts`) does with a press and two fingers, out of `./scan-input.ts` (the georeferencer's
 * panes group stayed within its budget): the pinch's view, the marker a drag carries and what a release says.
 */
import { emit } from '../../components/internal.js';
import type { Gesture, Pinch } from './scan-input.js';
import type { ScanMarker } from './scan-draw.js';
import { paneToScan, panView, rotateView, zoomView, type Point, type ScanView, type Size } from './scan-view.js';

/** Two fingers just down: the view, their spread and their midpoint. */
export function pinchOf(view: ScanView, [a, b]: readonly [Point, Point]): Pinch {
    return { view, startDistance: Math.hypot(b.x - a.x, b.y - a.y) || 1, centre: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
}

/** The view a pinch leaves with its fingers at their places now: zoomed about the first midpoint by how far they spread. */
export function pinchedView(pinch: Pinch, [a, b]: readonly [Point, Point], fitted: ScanView): ScanView {
    return zoomView(pinch.view, (Math.hypot(b.x - a.x, b.y - a.y) || 1) / pinch.startDistance, pinch.centre, fitted);
}

/** The marker being dragged at its pointer's place, while it moves (null: none). */
export function draggedMarker(gesture: Gesture | null, view: ScanView, previewScale: number): ScanMarker | null {
    if (gesture === null || !gesture.moved || gesture.marker === null) {
        return null;
    }
    return { ...gesture.marker, pixel: paneToScan(view, gesture.last, previewScale) };
}

/** A press that moved ended at the scan pixel: the marker it dragged is dropped there. */
function emitDropped(viewer: HTMLElement, gesture: Gesture, pixel: Point): void {
    if (gesture.marker !== null) {
        emit(viewer, 'hcm-move', { id: gesture.marker.id, pixel });
    }
}

/** A press ended at the scan pixel (not a drawn area): a marker dropped there, a pair picked (`adding`), or a marker or nothing chosen. */
export function emitReleased(viewer: HTMLElement & { readonly adding: boolean }, gesture: Gesture, pixel: Point): void {
    if (gesture.moved) {
        emitDropped(viewer, gesture, pixel);
    } else if (viewer.adding) {
        emit(viewer, 'hcm-pick', { pixel });
    } else {
        emit(viewer, 'hcm-select', { id: gesture.marker?.id ?? null });
    }
}

/** The view a drag without a marker leaves: panned by the drag, or (Ctrl) turned about the pane's centre by the angle it swept. */
export function draggedView(gesture: Gesture, at: Point, pane: Size): ScanView {
    if (gesture.turning !== true) {
        return panView(gesture.view, at.x - gesture.start.x, at.y - gesture.start.y);
    }
    const centre = { x: pane.width / 2, y: pane.height / 2 };
    const swept = Math.atan2(at.y - centre.y, at.x - centre.x) - Math.atan2(gesture.start.y - centre.y, gesture.start.x - centre.x);
    return rotateView(gesture.view, swept, centre);
}
