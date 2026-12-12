import { render, type TemplateResult } from 'lit';
import { describe, expect, it, vi } from 'vitest';

import { guide, previewControls, summary, tools, transforms, type GeorefContext } from '../../../src/admin/georef/georef-parts.js';
import type { GeorefIntentsPort, GeorefViewState } from '../../../src/admin/georef/georef-port.js';
import { georefState, georefVersion } from '../imagery/fixtures.js';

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

function makeContext(viewOverrides: Partial<GeorefViewState> = {}, contextOverrides: Partial<GeorefContext> = {}): GeorefContext {
    return {
        locale: 'en',
        view: georefState(viewOverrides),
        intents: fakeIntents(),
        locked: false,
        compact: false,
        mapCss: '',
        sort: 'pair',
        setSort: vi.fn(),
        addAtCentres: vi.fn(),
        full: false,
        toggleFull: vi.fn(),
        ...contextOverrides,
    };
}

function mount(template: TemplateResult): HTMLElement {
    const host = document.createElement('div');
    render(template, host);
    return host;
}

describe('georef-parts', () => {
    describe('summary', () => {
        it('renders fit RMSE, checkpoints, refit note, and over-threshold warning', () => {
            const base = georefState();
            const host = mount(
                summary(
                    makeContext({
                        fit: {
                            ...base.fit,
                            refusal: null,
                            fitRmseM: 2.1,
                            checkpointRmseM: 18.5,
                            checkpointCount: 2,
                            overThreshold: true,
                            refitted: true,
                        },
                        thresholdM: 10,
                    }),
                ),
            );

            expect(host.querySelector('.summary')?.textContent).toContain('2.1');
            expect(host.querySelector('.summary')?.textContent).toContain('18.5');
            expect(host.querySelector('[data-state="refitted"]')).not.toBeNull();
            expect(host.querySelector('[data-state="rmse-over"]')?.textContent).toContain('10');
        });

        it('renders no-checks text and omits optional notices when not refitted or over threshold', () => {
            const base = georefState();
            const host = mount(
                summary(
                    makeContext({
                        fit: {
                            ...base.fit,
                            refusal: null,
                            checkpointRmseM: null,
                            checkpointCount: 0,
                            overThreshold: false,
                            refitted: false,
                        },
                    }),
                ),
            );

            expect(host.querySelector('.summary')).not.toBeNull();
            expect(host.querySelector('[data-state="refitted"]')).toBeNull();
            expect(host.querySelector('[data-state="rmse-over"]')).toBeNull();
        });

        it('renders too-few and degenerate refusals', () => {
            const base = georefState();
            const tooFew = mount(
                summary(
                    makeContext({
                        transform: 'affine',
                        fit: { ...base.fit, refusal: 'too-few', missing: { affine: 1, poly2: 4, tps: 4 } },
                    }),
                ),
            );
            const degenerate = mount(
                summary(
                    makeContext({
                        fit: { ...base.fit, refusal: 'degenerate' },
                    }),
                ),
            );

            expect(tooFew.querySelector('[data-state="too-few"]')?.textContent).toContain('1');
            expect(degenerate.querySelector('[data-state="degenerate"]')).not.toBeNull();
        });
    });

    describe('transforms', () => {
        it('renders radios, disables missing or locked options, and calls setTransform', () => {
            const intents = fakeIntents();
            const host = mount(transforms(makeContext({}, { intents })));
            const radios = [...host.querySelectorAll('input[type="radio"]')] as HTMLInputElement[];

            expect(radios).toHaveLength(3);
            expect(radios[0]?.checked).toBe(true);
            expect(radios[0]?.disabled).toBe(false);
            expect(radios[1]?.disabled).toBe(true);
            expect(host.querySelectorAll('label[data-missing]')).toHaveLength(2);

            radios[0]?.dispatchEvent(new Event('change'));
            expect(intents.setTransform).toHaveBeenCalledWith('affine');

            const lockedHost = mount(transforms(makeContext({}, { locked: true, intents: null })));
            const lockedRadios = [...lockedHost.querySelectorAll('input[type="radio"]')] as HTMLInputElement[];
            expect(lockedRadios.every((radio) => radio.disabled)).toBe(true);
            lockedRadios[0]?.dispatchEvent(new Event('change'));
        });
    });

    describe('guide', () => {
        it('opens when there are no pairs and folds when pairs exist', () => {
            const openHost = mount(guide(makeContext({ pairs: [] })));
            const foldedHost = mount(guide(makeContext()));

            expect((openHost.querySelector('details.guide') as HTMLDetailsElement).open).toBe(true);
            expect(openHost.querySelectorAll('ol li')).toHaveLength(5);
            expect((foldedHost.querySelector('details.guide') as HTMLDetailsElement).open).toBe(false);
        });
    });

    describe('tools', () => {
        it('wires add, centres, fullscreen, save, snap, undo, and discard actions', () => {
            const intents = fakeIntents();
            const addAtCentres = vi.fn();
            const toggleFull = vi.fn();
            const host = mount(
                tools(
                    makeContext(
                        {
                            version: georefVersion({ state: 'published' }),
                            dirty: true,
                            canUndo: true,
                            adding: false,
                        },
                        { intents, addAtCentres, toggleFull, full: true, fullRefused: true },
                    ),
                ),
            );
            const buttons = [...host.querySelectorAll('hcm-button')];

            expect(buttons).toHaveLength(7);
            expect(host.querySelector('[data-state="full-refused"]')).not.toBeNull();
            for (const btn of buttons) {
                btn.click();
            }

            expect(intents.setAdding).toHaveBeenCalledWith(true);
            expect(addAtCentres).toHaveBeenCalledTimes(1);
            expect(toggleFull).toHaveBeenCalledTimes(1);
            expect(intents.save).toHaveBeenCalledTimes(1);
            expect(intents.snap).toHaveBeenCalledTimes(1);
            expect(intents.undo).toHaveBeenCalledTimes(1);
            expect(intents.discard).toHaveBeenCalledTimes(1);
        });

        it('handles saving, locked, null intents, null version, and refusal notice', () => {
            const host = mount(
                tools(
                    makeContext(
                        {
                            version: null,
                            dirty: false,
                            canUndo: false,
                            saving: true,
                            refusal: { key: 'adminContent.georef.degenerate' },
                        },
                        { intents: null, locked: true, full: false, fullRefused: false },
                    ),
                ),
            );

            expect(host.querySelectorAll('hcm-button')).toHaveLength(6);
            expect(host.querySelector('[data-state="full-refused"]')).toBeNull();
            expect(host.querySelector('p.alert[role="alert"]')?.textContent).not.toBe('');
            for (const btn of host.querySelectorAll('hcm-button')) {
                btn.click();
            }
        });

        it('renders half-pair hints for scan, map, ghost, adding, and idle states', () => {
            const pixelHalf = { pixel: { x: 10, y: 20 } };
            const geoHalf = { geo: { lat: 44.4, lng: 26.1 } };

            const scanOnly = mount(tools(makeContext({ half: pixelHalf, ghost: null })));
            const scanGhost = mount(tools(makeContext({ half: pixelHalf, ghost: geoHalf })));
            const mapOnly = mount(tools(makeContext({ half: geoHalf, ghost: null })));
            const mapGhost = mount(tools(makeContext({ half: geoHalf, ghost: pixelHalf })));
            const adding = mount(tools(makeContext({ half: null, adding: true })));
            const idle = mount(tools(makeContext({ half: null, adding: false })));

            expect(scanOnly.querySelector('p.note[role="status"]')?.textContent).not.toBe('');
            expect(scanGhost.querySelector('p.note[role="status"]')?.textContent).not.toBe('');
            expect(mapOnly.querySelector('p.note[role="status"]')?.textContent).not.toBe('');
            expect(mapGhost.querySelector('p.note[role="status"]')?.textContent).not.toBe('');
            expect(adding.querySelector('p.note[role="status"]')?.textContent).not.toBe('');
            expect(idle.querySelector('p.note[role="status"]')?.textContent).toBe('');
        });
    });

    describe('previewControls', () => {
        it('forwards switch and slider events and disables slider when preview is off', () => {
            const intents = fakeIntents();
            const host = mount(previewControls(makeContext({ showPreview: true, previewOpacity: 0.65 }, { intents })));

            host.querySelector('hcm-switch')?.dispatchEvent(new CustomEvent('hcm-change', { detail: { checked: false } }));
            host.querySelector('hcm-slider')?.dispatchEvent(new CustomEvent('hcm-input', { detail: { value: 42 } }));
            host.querySelector('hcm-slider')?.dispatchEvent(new CustomEvent('hcm-change', { detail: { value: 80 } }));

            expect(intents.togglePreview).toHaveBeenCalledWith(false);
            expect(intents.setPreviewOpacity).toHaveBeenNthCalledWith(1, 42);
            expect(intents.setPreviewOpacity).toHaveBeenNthCalledWith(2, 80);

            const offHost = mount(previewControls(makeContext({ showPreview: false }, { intents: null })));
            expect(offHost.querySelector('hcm-slider')?.hasAttribute('disabled')).toBe(true);
            offHost.querySelector('hcm-switch')?.dispatchEvent(new CustomEvent('hcm-change', { detail: { checked: true } }));
            offHost.querySelector('hcm-slider')?.dispatchEvent(new CustomEvent('hcm-input', { detail: { value: 10 } }));
        });
    });
});
