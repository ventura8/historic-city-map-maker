/**
 * The year's panel opened from the slider's keys (V13, `pill-date.ts`): the arrows up and down bring the year's next
 * date to the front and say it; with the panel open Tab enters it and Esc closes it; a press on the map, or a new year,
 * closes it, and a press in it keeps it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { deepActiveElement } from '../../src/components/focus.js';
import { HcmTimeline } from '../../src/viewer/hcm-timeline.js';
import { shadowQuery } from './doubles.js';
import { readyState } from './fake-store.js';
import { testManifest } from './fixtures.js';
import { EXPANDED, mountViewer, part, type Mounted } from './viewer-harness.js';
import { typed } from '../helpers.js';

function twoDates() {
    return testManifest((raw) => {
        const layers = raw['layers'] as Record<string, unknown>[];
        layers.push({ ...layers[1], id: 'kh4-1966b', date: '1966-09-03', label: { ro: 'Corona 1966 B', en: 'Corona 1966 B' }, order: 3 });
    });
}

function slider(mounted: Mounted): HTMLElement {
    return shadowQuery(part(mounted, 'hcm-timeline'), '[role="slider"]');
}

function key(mounted: Mounted, name: string): void {
    slider(mounted).dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, composed: true }));
}

function menu(mounted: Mounted): Element | null {
    return mounted.element.shadowRoot?.querySelector('hcm-date-menu') ?? null;
}

async function panelOpen(mounted: Mounted): Promise<void> {
    await vi.waitFor(() => {
        expect(menu(mounted)).not.toBeNull();
    });
    await mounted.element.updateComplete;
}

async function opened(): Promise<Mounted> {
    const mounted = await mountViewer(readyState(twoDates(), { year: 1966, locale: 'en' }), EXPANDED);
    slider(mounted).focus();
    key(mounted, 'Enter');
    await panelOpen(mounted);
    return mounted;
}

function press(target: EventTarget): void {
    target.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true, cancelable: true, composed: true }));
}

describe('<hcm-map-viewer>: the year panel from the slider keys (V13)', () => {
    afterEach(() => {
        document.body.replaceChildren();
    });

    it('happyPath_theArrowsUpAndDownBringTheNextDateToTheFrontAndSayIt', async () => {
        const mounted = await mountViewer(readyState(twoDates(), { year: 1966, locale: 'en' }), EXPANDED);
        const timeline = typed(part(mounted, 'hcm-timeline'), HcmTimeline);

        key(mounted, 'ArrowDown');
        await vi.waitFor(() => {
            expect(mounted.store.callsOf('pickLayer')).toEqual([['kh4-1966']]);
        });
        expect(timeline.said).toBe('1966, Corona 1966');
        await mounted.element.updateComplete;

        key(mounted, 'ArrowUp');
        await vi.waitFor(() => {
            expect(mounted.store.callsOf('pickLayer')).toEqual([['kh4-1966'], ['kh4-1966b']]);
        });
        expect(timeline.said).toMatch(/^September 3, 1966|^3 September 1966/u);
        expect(timeline.said).toContain('Corona 1966 B');
    });

    it('happyPath_tabEntersTheOpenPanelAtTheDateOnTopAndEscClosesIt', async () => {
        const mounted = await opened();

        key(mounted, 'Tab');
        expect(deepActiveElement()?.getAttribute('data-item')).toBe('kh4-1966b');

        key(mounted, 'Escape');
        await mounted.element.updateComplete;
        expect(menu(mounted)).toBeNull();
        expect(mounted.store.callsOf('pickLayer')).toEqual([]);
    });

    it('badPath_anotherKeyLeavesThePanelOpenAndANewYearClosesIt', async () => {
        const mounted = await opened();

        key(mounted, 'a');
        await mounted.element.updateComplete;
        expect(menu(mounted)).not.toBeNull();

        key(mounted, 'ArrowRight');
        await vi.waitFor(() => {
            expect(mounted.store.callsOf('setYear'), 'the next stop, later: 1977').toEqual([[1977]]);
        });
        await mounted.element.updateComplete;
        expect(menu(mounted)).toBeNull();
    });

    it('badPath_aPressOnTheMapClosesThePanelAndAPressInItKeepsIt', async () => {
        const mounted = await opened();

        const open = menu(mounted);
        press(open ?? mounted.element);
        await mounted.element.updateComplete;
        expect(menu(mounted), 'a press in the panel keeps it').not.toBeNull();

        press(mounted.element.mapContainer ?? mounted.element);
        await mounted.element.updateComplete;
        expect(menu(mounted)).toBeNull();
        expect(part(mounted, '.frame').inert).toBe(false);
    });
});
