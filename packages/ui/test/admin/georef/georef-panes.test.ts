// Unit tests for `georef-panes.ts`: covers the scan and map panes, turn controls, map-shows selector,
// attribution, compact pane switch, moving note, delete-selected, link toggles, and null-intent guards.
import { render } from 'lit';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { panes } from '../../../src/admin/georef/georef-panes.js';
import type { GeorefContext } from '../../../src/admin/georef/georef-parts.js';
import type { GeorefIntentsPort, GeorefViewState } from '../../../src/admin/georef/georef-port.js';
import { georefReference, georefState, georefVersion } from '../imagery/fixtures.js';

const LAYERS = [
    { id: 'plan-1911', label: { ro: 'Planul 1911', en: 'The 1911 plan' }, year: 1911 },
    { id: 'corona-1968', label: { ro: 'Corona 1968' }, year: 1968 },
];

const SUGGESTION = {
    label: 'a1',
    pair: { id: 's1', pixel: { x: 50, y: 60 }, geo: { lat: 44.4, lng: 26.1 }, enabled: true, origin: 'auto' as const, score: 0.9 },
    level: 'high' as const,
    offsetM: 3.2,
};

const hosts: HTMLElement[] = [];

function fakeIntents(): GeorefIntentsPort {
    return {
        retry: vi.fn(),
        setAdding: vi.fn(),
        pickScan: vi.fn(),
        addAtCentres: vi.fn(),
        movePixel: vi.fn(),
        moveGeo: vi.fn(),
        select: vi.fn(),
        remove: vi.fn(),
        setBase: vi.fn(),
        setRotateLinked: vi.fn(),
        rotateMap: vi.fn(),
        toggle: vi.fn(),
        cancelHalf: vi.fn(),
        addAt: vi.fn(),
        pickUp: vi.fn(),
        mapTarget: vi.fn(() => null),
        acceptSuggestion: vi.fn(),
        acceptAllSuggestions: vi.fn(),
        rejectSuggestion: vi.fn(),
        selectSuggestion: vi.fn(),
        setTransform: vi.fn(),
        setReference: vi.fn(),
        setPreviewOpacity: vi.fn(),
        togglePreview: vi.fn(),
        setPane: vi.fn(),
        save: vi.fn(() => Promise.resolve(true)),
        snap: vi.fn(() => Promise.resolve(true)),
        discard: vi.fn(),
        undo: vi.fn(),
        attachMap: vi.fn(),
        zoomBy: vi.fn(),
        setMapFocus: vi.fn(),
        nudgeMap: vi.fn(),
        setLinked: vi.fn(),
        scanMoved: vi.fn(),
    };
}

function makeContext(overrides: Partial<GeorefContext> = {}, viewOverrides: Partial<GeorefViewState> = {}): GeorefContext {
    return {
        locale: 'en',
        view: georefState(viewOverrides),
        intents: fakeIntents(),
        locked: false,
        compact: false,
        mapCss: '/map.css',
        sort: 'pair',
        setSort: vi.fn(),
        addAtCentres: vi.fn(),
        full: false,
        toggleFull: vi.fn(),
        ...overrides,
    };
}

function renderPanes(context: GeorefContext): HTMLElement {
    const host = document.createElement('div');
    document.body.append(host);
    hosts.push(host);
    render(panes(context), host);
    return host;
}

function query<T extends Element = HTMLElement>(host: ParentNode, selector: string): T {
    const element = host.querySelector<T>(selector);
    if (element === null) {
        throw new Error(`Missing element: ${selector}`);
    }
    return element;
}

function dispatch(target: Element, type: string, detail?: unknown): void {
    target.dispatchEvent(new CustomEvent(type, { detail }));
}

describe('georef panes', () => {
    afterEach(() => {
        for (const host of hosts.splice(0)) {
            host.remove();
        }
    });

    it('renders the scan viewer with markers, suggestions, half/ghost pixels, and forwards all scan events', () => {
        const intents = fakeIntents();
        const host = renderPanes(
            makeContext(
                { intents },
                {
                    half: { pixel: { x: 10, y: 20 } },
                    ghost: { geo: { lat: 44.4, lng: 26.1 } },
                    adding: false,
                    moving: { id: 'g2', pane: 'scan' },
                    version: georefVersion({ opening: { x: 1, y: 2, width: 300, height: 200 } }),
                    suggestions: {
                        matched: true,
                        total: 1,
                        pending: [SUGGESTION],
                        selected: 's1',
                        confident: null,
                        noSpread: false,
                        outsideCity: false,
                    },
                },
            ),
        );

        const viewer = query<HTMLElement & Record<string, unknown>>(host, 'hcm-scan-viewer');
        expect(viewer['half']).toEqual({ x: 10, y: 20 });
        expect(viewer['ghost']).toBeNull();
        expect(viewer.hasAttribute('adding')).toBe(true);
        expect((viewer['markers'] as unknown[]).length).toBe(4);
        expect((viewer['suggestions'] as unknown[]).length).toBe(1);
        expect(query(host, '[data-state="moving"]').textContent).toContain('2');

        dispatch(viewer, 'hcm-pick', { pixel: { x: 12, y: 34 } });
        dispatch(viewer, 'hcm-select', { id: 'g1' });
        dispatch(viewer, 'hcm-move', { id: 'g1', pixel: { x: 56, y: 78 } });
        dispatch(viewer, 'hcm-delete', { id: 'g1' });
        dispatch(viewer, 'hcm-escape');
        dispatch(viewer, 'hcm-view', { centre: { x: 500, y: 500 }, scale: 1 });

        expect(intents.pickScan).toHaveBeenCalledWith({ x: 12, y: 34 });
        expect(intents.select).toHaveBeenCalledWith('g1');
        expect(intents.movePixel).toHaveBeenCalledWith('g1', { x: 56, y: 78 });
        expect(intents.remove).toHaveBeenCalledWith('g1');
        expect(intents.cancelHalf).toHaveBeenCalledTimes(1);
        expect(intents.scanMoved).toHaveBeenCalledWith({ centre: { x: 500, y: 500 }, scale: 1 });
    });

    it('renders no-scan note when version, scan, or image failed, and handles non-ready scan status', () => {
        const noVersion = renderPanes(makeContext({}, { version: null }));
        expect(query(noVersion, '[data-state="no-scan"]')).toBeTruthy();

        const noScan = renderPanes(makeContext({}, { version: georefVersion({ scan: null }) }));
        expect(query(noScan, '[data-state="no-scan"]')).toBeTruthy();

        const failed = renderPanes(makeContext({}, { scan: { status: 'failed' } }));
        expect(query(failed, '[data-state="no-scan"]')).toBeTruthy();

        const loading = renderPanes(makeContext({}, { scan: { status: 'loading' }, adding: true }));
        const viewer = query<HTMLElement & Record<string, unknown>>(loading, 'hcm-scan-viewer');
        expect(viewer['src']).toBe('');
        expect(viewer.hasAttribute('adding')).toBe(true);
    });

    it('turns the scan viewer and map pane via turn buttons, including when the viewer element is absent', () => {
        const intents = fakeIntents();
        const host = renderPanes(makeContext({ intents }));

        const viewer = query<HTMLElement & { rotateBy: ReturnType<typeof vi.fn>; upright: ReturnType<typeof vi.fn> }>(
            host,
            '.scan-pane hcm-scan-viewer',
        );
        viewer.rotateBy = vi.fn(() => true);
        viewer.upright = vi.fn(() => true);

        query(host, '.scan-pane [data-turn="left"]').dispatchEvent(new MouseEvent('click'));
        query(host, '.scan-pane [data-turn="right"]').dispatchEvent(new MouseEvent('click'));
        query(host, '.scan-pane [data-turn="scanUp"]').dispatchEvent(new MouseEvent('click'));

        expect(viewer.rotateBy).toHaveBeenCalledWith((-15 * Math.PI) / 180);
        expect(viewer.rotateBy).toHaveBeenCalledWith((15 * Math.PI) / 180);
        expect(viewer.upright).toHaveBeenCalledTimes(1);

        viewer.remove();
        query(host, '.scan-pane [data-turn="left"]').dispatchEvent(new MouseEvent('click'));
        query(host, '.scan-pane [data-turn="scanUp"]').dispatchEvent(new MouseEvent('click'));

        query(host, '.map-pane [data-turn="left"]').dispatchEvent(new MouseEvent('click'));
        query(host, '.map-pane [data-turn="right"]').dispatchEvent(new MouseEvent('click'));
        query(host, '.map-pane [data-turn="mapUp"]').dispatchEvent(new MouseEvent('click'));

        expect(intents.rotateMap).toHaveBeenCalledWith(-15);
        expect(intents.rotateMap).toHaveBeenCalledWith(15);
        expect(intents.rotateMap).toHaveBeenCalledWith(null);
    });

    it('renders map-shows choices, handles selection changes, and formats attribution for all states', () => {
        const intents = fakeIntents();
        const host = renderPanes(makeContext({ intents }, { baseLayers: LAYERS, reference: 'osm' }));
        const select = query<HTMLSelectElement>(host, 'select#map-shows');

        select.value = 'layer:plan-1911';
        select.dispatchEvent(new Event('change'));
        select.value = 'reference:s2';
        select.dispatchEvent(new Event('change'));
        select.value = 'unknown';
        select.dispatchEvent(new Event('change'));

        expect(intents.setBase).toHaveBeenCalledWith('plan-1911');
        expect(intents.setBase).toHaveBeenCalledWith(null);
        expect(intents.setReference).toHaveBeenCalledWith('s2');

        const s2Host = renderPanes(makeContext({}, { reference: 's2', base: null }));
        expect(query(s2Host, '.map-pane .note').textContent).toContain('2025');

        const s2NoDate = renderPanes(
            makeContext({}, { reference: 's2', version: georefVersion({ reference: georefReference({ s2Date: null }) }) }),
        );
        expect(query(s2NoDate, '.map-pane .note').textContent).toBeTruthy();

        const noRef = renderPanes(makeContext({}, { reference: null, version: georefVersion({ reference: null }) }));
        expect(noRef.querySelector('select#map-shows')).toBeNull();
        expect(query(noRef, '.map-pane .note').textContent).toBeTruthy();

        const roLayer = renderPanes(makeContext({ locale: 'ro' }, { baseLayers: LAYERS, base: 'plan-1911' }));
        expect(query(roLayer, '.map-pane .note').textContent).toContain('Planul 1911');
    });

    it('forwards map pane events, compact pane switch, delete-selected, and link/rotate toggles', () => {
        const intents = fakeIntents();
        const host = renderPanes(
            makeContext(
                { intents, compact: true },
                { selected: 'g2', linked: true, rotateLinked: false, moving: { id: 'g1', pane: 'map' } },
            ),
        );

        const map = query(host, 'hcm-admin-map');
        const container = document.createElement('div');
        dispatch(map, 'hcm-map-host', { container });
        dispatch(map, 'hcm-zoom', { delta: 1 });
        dispatch(map, 'hcm-map-focus', { focused: true });
        dispatch(map, 'hcm-map-nudge', { dx: 10, dy: -5 });
        dispatch(map, 'hcm-map-delete');

        expect(intents.attachMap).toHaveBeenCalledWith(container);
        expect(intents.zoomBy).toHaveBeenCalledWith(1);
        expect(intents.setMapFocus).toHaveBeenCalledWith(true);
        expect(intents.nudgeMap).toHaveBeenCalledWith(10, -5);
        expect(intents.remove).toHaveBeenCalledWith('g2');

        dispatch(query(host, 'hcm-segmented-button'), 'hcm-change', { value: 'map' });
        expect(intents.setPane).toHaveBeenCalledWith('map');

        query(host, '[data-action="delete-selected"]').dispatchEvent(new MouseEvent('click'));
        expect(intents.remove).toHaveBeenCalledTimes(2);

        query(host, '[data-action="link-views"]').dispatchEvent(new MouseEvent('click'));
        query(host, '[data-action="rotate-together"]').dispatchEvent(new MouseEvent('click'));
        expect(intents.setLinked).toHaveBeenCalledWith(false);
        expect(intents.setRotateLinked).toHaveBeenCalledWith(true);
    });

    it('handles locked delete, unfitted link state, and null intents without throwing', () => {
        const intents = fakeIntents();
        const lockedHost = renderPanes(
            makeContext({ intents, locked: true }, { selected: 'g2', fit: { ...georefState().fit, refusal: 'too-few' } }),
        );
        dispatch(query(lockedHost, 'hcm-admin-map'), 'hcm-map-delete');
        expect(intents.remove).not.toHaveBeenCalled();
        expect(query(lockedHost, '[data-state="link-no-fit"]')).toBeTruthy();

        const nullHost = renderPanes(
            makeContext({ intents: null, compact: true }, { selected: 'g1', baseLayers: LAYERS, reference: 'osm' }),
        );
        const viewer = query(nullHost, 'hcm-scan-viewer');
        dispatch(viewer, 'hcm-pick', { pixel: { x: 1, y: 2 } });
        dispatch(viewer, 'hcm-select', { id: 'g1' });
        dispatch(viewer, 'hcm-move', { id: 'g1', pixel: { x: 1, y: 2 } });
        dispatch(viewer, 'hcm-delete', { id: 'g1' });
        dispatch(viewer, 'hcm-escape');
        dispatch(viewer, 'hcm-view', { centre: { x: 1, y: 2 }, scale: 1 });

        const map = query(nullHost, 'hcm-admin-map');
        dispatch(map, 'hcm-map-host', { container: document.createElement('div') });
        dispatch(map, 'hcm-zoom', { delta: -1 });
        dispatch(map, 'hcm-map-focus', { focused: false });
        dispatch(map, 'hcm-map-nudge', { dx: 0, dy: 0 });
        dispatch(map, 'hcm-map-delete');

        dispatch(query(nullHost, 'hcm-segmented-button'), 'hcm-change', { value: 'scan' });
        query(nullHost, '.map-pane [data-turn="left"]').dispatchEvent(new MouseEvent('click'));
        query(nullHost, '[data-action="link-views"]').dispatchEvent(new MouseEvent('click'));
        query(nullHost, '[data-action="rotate-together"]').dispatchEvent(new MouseEvent('click'));

        const select = query<HTMLSelectElement>(nullHost, 'select#map-shows');
        select.value = 'layer:plan-1911';
        select.dispatchEvent(new Event('change'));
        expect(select.value).toBe('layer:plan-1911');
    });
});
