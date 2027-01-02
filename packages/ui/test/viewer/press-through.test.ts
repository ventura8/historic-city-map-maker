import { afterEach, describe, expect, it } from 'vitest';

import { deepestAt, passToTimeline, pressThrough } from '../../src/viewer/press-through.js';

interface World {
    readonly viewer: HTMLElement;
    readonly dock: HTMLElement;
    readonly stop: HTMLElement;
    readonly pill: HTMLElement;
    readonly map: HTMLElement;
    readonly track: HTMLElement;
}

const BOX = 'position: absolute; width: 100px; height: 40px';

/** A viewer with a shadow root holding a map and a timeline dock, whose timeline has its own shadow root with a stop and the pill. */
function world(): World {
    const viewer = document.createElement('div');
    viewer.style.cssText = 'position: fixed; left: 0; top: 0; width: 400px; height: 400px';
    const root = viewer.attachShadow({ mode: 'open' });
    const map = document.createElement('div');
    map.style.cssText = `${BOX}; left: 0; top: 0`;
    const dock = document.createElement('div');
    dock.className = 'dock timeline';
    dock.style.cssText = 'position: absolute; left: 0; top: 200px; width: 400px; height: 40px';
    const timeline = document.createElement('div');
    timeline.style.cssText = 'width: 400px; height: 40px';
    const inner = timeline.attachShadow({ mode: 'open' });
    const track = document.createElement('div');
    const stop = document.createElement('div');
    stop.style.cssText = `${BOX}; left: 0; top: 0`;
    const pill = document.createElement('div');
    pill.setAttribute('data-year-pill', '');
    pill.style.cssText = `${BOX}; left: 200px; top: 0`;
    track.append(stop, pill);
    inner.append(track);
    dock.append(timeline);
    root.append(map, dock);
    document.body.append(viewer);
    return { viewer, dock, stop, pill, map, track };
}

function press(x: number, y: number): PointerEvent {
    return new PointerEvent('pointerdown', { clientX: x, clientY: y, button: 0, buttons: 1, pointerId: 7, pointerType: 'mouse' });
}

function presses(element: HTMLElement): PointerEvent[] {
    const seen: PointerEvent[] = [];
    element.addEventListener('pointerdown', (event) => {
        seen.push(event);
    });
    return seen;
}

describe('press-through', () => {
    afterEach(() => {
        document.body.replaceChildren();
    });

    it('happyPath_aPressOverAYearReachesItThroughTheShadowRoots', () => {
        const { viewer, stop } = world();
        const seen = presses(stop);

        expect(passToTimeline(viewer, press(50, 220))).toBe(true);

        expect(seen).toHaveLength(1);
        expect(seen[0]?.clientX).toBe(50);
        expect(seen[0]?.pointerId).toBe(7);
        expect(seen[0]?.composed).toBe(true);
    });

    it('badPath_aPressOverThePillOrTheMapIsNotPassedOn', () => {
        const { viewer, pill, map } = world();
        const onPill = presses(pill);
        const onMap = presses(map);

        expect(passToTimeline(viewer, press(250, 220))).toBe(false);
        expect(passToTimeline(viewer, press(50, 20))).toBe(false);
        expect(passToTimeline(viewer, press(390, 390))).toBe(false);

        expect(onPill).toHaveLength(0);
        expect(onMap).toHaveLength(0);
    });

    it('happyPath_aPressOnThePillSlidingAcrossAYearReachesTheTrack', () => {
        const { viewer, pill, track } = world();
        const onPill = presses(pill);
        const onTrack = presses(track);
        const slide = pill.animate({ opacity: [1, 0.5] }, 10_000);

        expect(passToTimeline(viewer, press(250, 220))).toBe(true);
        slide.cancel();
        expect(passToTimeline(viewer, press(250, 220))).toBe(false);

        expect(onTrack).toHaveLength(1);
        expect(onPill).toHaveLength(0);
    });

    it('badPath_aViewerWithoutAShadowRootOrADockTakesNothing', () => {
        const bare = document.createElement('div');
        document.body.append(bare);
        const { viewer, dock } = world();
        dock.remove();

        expect(passToTimeline(bare, press(50, 220))).toBe(false);
        expect(passToTimeline(viewer, press(50, 220))).toBe(false);
    });

    it('happyPath_deepestAtStopsAtAnElementWithoutAShadowRoot', () => {
        const { stop } = world();

        expect(deepestAt(document, 50, 220)).toBe(stop);
        expect(deepestAt(document, -5, -5)).toBeNull();
        expect(pressThrough(document, stop, press(-5, -5))).toBe(false);
    });
});
