import { afterEach, describe, expect, it, vi } from 'vitest';

import { LONG_PRESS_MS, menuAt, MenuGestures } from '../../../src/admin/georef/georef-menu-host.js';
import type { GeorefIntentsPort } from '../../../src/admin/georef/georef-port.js';

function rect(left: number, top: number, width: number, height: number): DOMRect {
    return new DOMRect(left, top, width, height);
}

function makePane(kind: 'scan-pane' | 'map-pane', surfaceTag?: 'hcm-scan-viewer' | 'hcm-admin-map'): HTMLElement {
    const pane = document.createElement('div');
    pane.className = kind;
    if (surfaceTag !== undefined) {
        pane.append(document.createElement(surfaceTag));
    }
    return pane;
}

function touch(target: EventTarget, type: string, x: number, y: number, extra: PointerEventInit = {}): void {
    const init: PointerEventInit = {
        bubbles: true,
        composed: true,
        cancelable: true,
        pointerType: 'touch',
        isPrimary: true,
        pointerId: 1,
        clientX: x,
        clientY: y,
        ...extra,
    };
    target.dispatchEvent(new PointerEvent(type, init));
}

function contextClick(target: EventTarget, x: number, y: number): MouseEvent {
    const event = new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true, clientX: x, clientY: y });
    target.dispatchEvent(event);
    return event;
}

function keyDown(target: EventTarget, key: string, shiftKey = false): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, composed: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
}

afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
});

describe('menuAt', () => {
    it('happyPath_scanPaneReadsTargetFromScanViewer', () => {
        const pane = makePane('scan-pane', 'hcm-scan-viewer');
        const viewer = pane.querySelector('hcm-scan-viewer') as HTMLElement;
        const targetAt = vi.fn(() => ({ pixel: { x: 40, y: 50 }, hit: 'p1' }));
        Object.assign(viewer, { targetAt });

        const opened = menuAt(pane, { x: 120, y: 80 }, null, false);

        expect(targetAt).toHaveBeenCalledWith({ clientX: 120, clientY: 80 });
        expect(opened).toEqual({ pane: 'scan', at: { x: 120, y: 80 }, end: { pixel: { x: 40, y: 50 } }, hit: 'p1' });
    });

    it('happyPath_mapPaneTranslatesViewportPointAndReadsMapTarget', () => {
        const pane = makePane('map-pane', 'hcm-admin-map');
        const map = pane.querySelector('hcm-admin-map') as HTMLElement;
        map.getBoundingClientRect = () => rect(20, 30, 200, 100);
        const mapTarget = vi.fn(() => ({ geo: { lat: 44.4, lng: 26.1 }, hit: 'g1' }));
        const intents = { mapTarget } as unknown as GeorefIntentsPort;

        const opened = menuAt(pane, { x: 70, y: 90 }, intents, false);

        expect(mapTarget).toHaveBeenCalledWith({ x: 50, y: 60 });
        expect(opened).toEqual({ pane: 'map', at: { x: 70, y: 90 }, end: { geo: { lat: 44.4, lng: 26.1 } }, hit: 'g1' });
    });

    it('happyPath_mapPaneWithoutTargetReturnsEmptyMenuWhenAlwaysTrue', () => {
        const pane = makePane('map-pane', 'hcm-admin-map');
        const map = pane.querySelector('hcm-admin-map') as HTMLElement;
        map.getBoundingClientRect = () => rect(0, 0, 100, 100);
        const intents = { mapTarget: () => null } as unknown as GeorefIntentsPort;

        expect(menuAt(pane, { x: 10, y: 15 }, null, true)).toEqual({ pane: 'map', at: { x: 10, y: 15 }, end: null, hit: null });
        expect(menuAt(pane, { x: 10, y: 15 }, intents, true)).toEqual({ pane: 'map', at: { x: 10, y: 15 }, end: null, hit: null });
    });

    it('badPath_missingSurfaceOrMissingMapTargetReturnsNull', () => {
        const emptyPane = makePane('scan-pane');
        const mapPane = makePane('map-pane', 'hcm-admin-map');
        const map = mapPane.querySelector('hcm-admin-map') as HTMLElement;
        map.getBoundingClientRect = () => rect(0, 0, 100, 100);
        const intents = { mapTarget: () => null } as unknown as GeorefIntentsPort;

        expect(menuAt(emptyPane, { x: 10, y: 10 }, null, true)).toBeNull();
        expect(menuAt(mapPane, { x: 10, y: 10 }, null, false)).toBeNull();
        expect(menuAt(mapPane, { x: 10, y: 10 }, intents, false)).toBeNull();
    });
});

describe('MenuGestures', () => {
    it('happyPath_contextMenuOpensAtPointerAndIgnoresOutside', () => {
        const root = document.createElement('div');
        const scanPane = makePane('scan-pane', 'hcm-scan-viewer');
        const outside = document.createElement('button');
        root.append(scanPane, outside);
        document.body.append(root);
        const open = vi.fn();
        new MenuGestures(open).attach(root);

        const insideEvent = contextClick(scanPane.firstElementChild as Element, 55, 65);
        const outsideEvent = contextClick(outside, 5, 5);

        expect(insideEvent.defaultPrevented).toBe(true);
        expect(outsideEvent.defaultPrevented).toBe(false);
        expect(open).toHaveBeenCalledOnce();
        expect(open).toHaveBeenCalledWith(scanPane, { x: 55, y: 65 });
    });

    it('happyPath_keyboardContextMenuAndShiftF10OpenAtPaneCentre', () => {
        const root = document.createElement('div');
        const scanPane = makePane('scan-pane', 'hcm-scan-viewer');
        const viewer = scanPane.querySelector('hcm-scan-viewer') as HTMLElement;
        viewer.getBoundingClientRect = () => rect(10, 20, 200, 100);
        const emptyPane = makePane('map-pane');
        emptyPane.getBoundingClientRect = () => rect(40, 60, 80, 40);
        const outside = document.createElement('div');
        root.append(scanPane, emptyPane, outside);
        document.body.append(root);
        const open = vi.fn();
        new MenuGestures(open).attach(root);

        expect(keyDown(viewer, 'ContextMenu').defaultPrevented).toBe(true);
        expect(keyDown(emptyPane, 'F10', true).defaultPrevented).toBe(true);
        expect(keyDown(viewer, 'F10', false).defaultPrevented).toBe(false);
        expect(keyDown(viewer, 'Enter').defaultPrevented).toBe(false);
        expect(keyDown(outside, 'ContextMenu').defaultPrevented).toBe(false);

        expect(open).toHaveBeenCalledTimes(2);
        expect(open).toHaveBeenNthCalledWith(1, scanPane, { x: 110, y: 70 });
        expect(open).toHaveBeenNthCalledWith(2, emptyPane, { x: 80, y: 80 });
    });

    it('happyPath_touchLongPressOpensCancelsScanGestureAndSwallowsClick', () => {
        vi.useFakeTimers();
        const root = document.createElement('div');
        const scanPane = makePane('scan-pane', 'hcm-scan-viewer');
        const viewer = scanPane.querySelector('hcm-scan-viewer') as HTMLElement;
        const cancelGesture = vi.fn();
        Object.assign(viewer, { cancelGesture });
        root.append(scanPane);
        document.body.append(root);
        const open = vi.fn();
        new MenuGestures(open).attach(root);
        const seenClicks = vi.fn();
        viewer.addEventListener('click', seenClicks);

        touch(viewer, 'pointerdown', 30, 40);
        vi.advanceTimersByTime(LONG_PRESS_MS);
        const dupContext = contextClick(viewer, 30, 40);
        const swallowed = new MouseEvent('click', { bubbles: true, composed: true, cancelable: true });
        viewer.dispatchEvent(swallowed);
        const normal = new MouseEvent('click', { bubbles: true, composed: true, cancelable: true });
        viewer.dispatchEvent(normal);

        expect(cancelGesture).toHaveBeenCalledOnce();
        expect(open).toHaveBeenCalledOnce();
        expect(open).toHaveBeenCalledWith(scanPane, { x: 30, y: 40 });
        expect(dupContext.defaultPrevented).toBe(true);
        expect(swallowed.defaultPrevented).toBe(true);
        expect(normal.defaultPrevented).toBe(false);
        expect(seenClicks).toHaveBeenCalledOnce();
    });

    it('happyPath_touchContextMenuBeforeTimerFiresLongPressOnce', () => {
        vi.useFakeTimers();
        const root = document.createElement('div');
        const mapPane = makePane('map-pane', 'hcm-admin-map');
        const map = mapPane.querySelector('hcm-admin-map') as HTMLElement;
        root.append(mapPane);
        document.body.append(root);
        const open = vi.fn();
        new MenuGestures(open).attach(root);

        touch(map, 'pointerdown', 25, 35);
        const ctx = contextClick(map, 26, 36);
        vi.advanceTimersByTime(LONG_PRESS_MS);

        expect(ctx.defaultPrevented).toBe(true);
        expect(open).toHaveBeenCalledOnce();
        expect(open).toHaveBeenCalledWith(mapPane, { x: 25, y: 35 });
    });

    it('happyPath_smallDriftOrOtherPointerMoveKeepsLongPress', () => {
        vi.useFakeTimers();
        const root = document.createElement('div');
        const mapPane = makePane('map-pane', 'hcm-admin-map');
        const map = mapPane.querySelector('hcm-admin-map') as HTMLElement;
        root.append(mapPane);
        document.body.append(root);
        const open = vi.fn();
        new MenuGestures(open).attach(root);

        touch(map, 'pointerdown', 100, 100, { pointerId: 3 });
        touch(map, 'pointermove', 103, 104, { pointerId: 3 });
        touch(map, 'pointermove', 200, 200, { pointerId: 4 });
        vi.advanceTimersByTime(LONG_PRESS_MS);

        expect(open).toHaveBeenCalledOnce();
        expect(open).toHaveBeenCalledWith(mapPane, { x: 100, y: 100 });
    });

    it('badPath_driftPointerUpCancelOrIgnoredPointersDoNotOpen', () => {
        vi.useFakeTimers();
        const root = document.createElement('div');
        const mapPane = makePane('map-pane', 'hcm-admin-map');
        const map = mapPane.querySelector('hcm-admin-map') as HTMLElement;
        const outside = document.createElement('div');
        root.append(mapPane, outside);
        document.body.append(root);
        const open = vi.fn();
        new MenuGestures(open).attach(root);

        touch(map, 'pointermove', 20, 20);
        touch(map, 'pointerdown', 10, 10);
        touch(map, 'pointermove', 30, 10);
        vi.advanceTimersByTime(LONG_PRESS_MS);

        touch(map, 'pointerdown', 10, 10);
        touch(map, 'pointerup', 10, 10);
        vi.advanceTimersByTime(LONG_PRESS_MS);

        touch(map, 'pointerdown', 10, 10);
        touch(map, 'pointercancel', 10, 10);
        vi.advanceTimersByTime(LONG_PRESS_MS);

        touch(map, 'pointerdown', 10, 10, { pointerType: 'mouse' });
        touch(map, 'pointerdown', 10, 10, { isPrimary: false });
        touch(outside, 'pointerdown', 10, 10);
        vi.advanceTimersByTime(LONG_PRESS_MS);

        expect(open).not.toHaveBeenCalled();
    });
});
