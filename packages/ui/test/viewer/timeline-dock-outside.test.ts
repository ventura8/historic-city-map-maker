import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';

import { HcmTimeline } from '../../src/viewer/hcm-timeline.js';
import { shadowQuery } from './doubles.js';
import { readyState } from './fake-store.js';
import { testManifest } from './fixtures.js';
import { EXPANDED, mountViewer, part, type Mounted } from './viewer-harness.js';
import { typed } from '../helpers.js';

/**
 * V68 (the owner's report, 2026-12-08): with a year's menu open, one press on another year closes the menu and selects
 * that year; a press on the pill or on the map only closes it. The press is passed on by `elementFromPoint`, which finds
 * nothing outside the browser's viewport: each test sets the viewport the viewer is mounted in, as an earlier file in a full
 * run may leave a smaller one (docs/LESSONS.md 914: the stop and the map's centre lay below it, 2026-12-09).
 */

/** The test manifest with a second layer of 1966, dated, so 1966 has two dates and a menu. */
function twoDates() {
    return testManifest((raw) => {
        const layers = raw['layers'] as Record<string, unknown>[];
        const [, corona] = layers;
        layers.push({ ...corona, id: 'kh4-1966b', date: '1966-09-03', label: { ro: 'Corona 1966 B', en: 'Corona 1966 B' }, order: 3 });
    });
}

function timelineOf(mounted: Mounted): HcmTimeline {
    return typed(part(mounted, 'hcm-timeline'), HcmTimeline);
}

/** Opens 1966's menu as a visitor does, by a click on its stop: a modal menu with its scrim. */
async function opened(): Promise<Mounted> {
    const mounted = await mountViewer(readyState(twoDates(), { year: 1966 }), EXPANDED);
    const thumb = shadowQuery(timelineOf(mounted), '.thumb').getBoundingClientRect();
    const year = shadowQuery(timelineOf(mounted), '.stop.selected').getBoundingClientRect();
    const at = { clientX: year.x + year.width / 2, clientY: thumb.y + thumb.height / 2, button: 0, bubbles: true, composed: true };
    shadowQuery(timelineOf(mounted), '.track').dispatchEvent(new PointerEvent('pointerdown', { ...at, cancelable: true }));
    window.dispatchEvent(new PointerEvent('pointerup', at));
    await vi.waitFor(() => {
        expect(shadowQuery(part(mounted, 'hcm-date-menu'), '.scrim')).toBeInstanceOf(HTMLElement);
    });
    return mounted;
}

/** A press and release on the open menu's scrim at the point `at`. */
async function pressScrim(mounted: Mounted, at: { readonly x: number; readonly y: number }): Promise<void> {
    const init = { clientX: at.x, clientY: at.y, button: 0, buttons: 1, bubbles: true, cancelable: true, composed: true };
    shadowQuery(part(mounted, 'hcm-date-menu'), '.scrim').dispatchEvent(new PointerEvent('pointerdown', init));
    await mounted.element.updateComplete;
    window.dispatchEvent(new PointerEvent('pointerup', { ...init, buttons: 0 }));
    await mounted.element.updateComplete;
}

function centre(element: Element): { x: number; y: number } {
    const box = element.getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** The middle of `stop` once the year pill, which slides to its year, no longer covers it: a press on the pill selects nothing. */
async function clearOfPill(timeline: HcmTimeline, stop: Element): Promise<{ x: number; y: number }> {
    return vi.waitFor(() => {
        const at = centre(stop);
        const pill = shadowQuery(timeline, '.thumb').getBoundingClientRect();
        expect(at.x < pill.left || at.x > pill.right, 'the year pill covers the other year').toBe(true);
        return at;
    });
}

describe('<hcm-map-viewer>: a press outside an open date menu (V68)', () => {
    beforeEach(async () => {
        await page.viewport(1280, 900);
    });

    afterEach(() => {
        document.body.replaceChildren();
    });

    it('happyPath_onePressOnAnotherYearClosesTheMenuAndSelectsThatYear', async () => {
        const mounted = await opened();
        const timeline = timelineOf(mounted);
        const index = timeline.stops.indexOf(1977);
        const other = shadowQuery(timeline, `.stop:nth-child(${String(index + 1)})`);

        await pressScrim(mounted, await clearOfPill(timeline, other));

        expect(mounted.element.shadowRoot?.querySelector('hcm-date-menu')?.anchor ?? null).toBeNull();
        expect(mounted.store.callsOf('setYear')).toEqual([[1977]]);
    });

    it('badPath_aPressOnTheMapOnlyClosesTheMenu', async () => {
        const mounted = await opened();

        await pressScrim(mounted, centre(part(mounted, '.map')));

        expect(mounted.element.shadowRoot?.querySelector('hcm-date-menu')?.anchor ?? null).toBeNull();
        expect(mounted.store.callsOf('setYear')).toEqual([]);
    });
});
