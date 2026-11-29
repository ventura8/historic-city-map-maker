// The Imagery page's small parts, rendered on their own: the frames that do not show the city (`excluded-frames.ts`), the
// page of such a frame and the Import button without intents (`scene-detail.ts`), and a version's job log (`version-logs.ts`).
import { render, type TemplateResult } from 'lit';
import { afterEach, describe, expect, it } from 'vitest';

import type { ImageryContext } from '../../../src/admin/imagery/context.js';
import { excludedRows } from '../../../src/admin/imagery/excluded-frames.js';
import type { ImageryViewState } from '../../../src/admin/imagery/imagery-port.js';
import { importButton, sceneDetail } from '../../../src/admin/imagery/scene-detail.js';
import { logs } from '../../../src/admin/imagery/version-logs.js';
import { imageryState, ready, scene } from './fixtures.js';

const COARSE = 'The pixels are larger than 30 metres. Choose a more detailed frame.';
const OUTSIDE = 'The frame covers less than 20% of the city. Choose another frame.';

afterEach(() => {
    document.body.replaceChildren();
});

function contextOf(view: ImageryViewState, gone: string[] = []): ImageryContext {
    return {
        ...{ locale: 'en', view, intents: null, readOnly: false, href: () => '#/imagery' },
        go: (params) => {
            gone.push(params.join('/'));
        },
        ...{ ask: () => undefined, refresh: () => undefined, focusDetail: () => undefined, showMap: () => undefined },
    };
}

function shown(template: TemplateResult): HTMLElement {
    const host = document.createElement('div');
    document.body.append(host);
    render(template, host);
    return host;
}

describe('excludedRows', () => {
    it('happyPath_aCoarseFrameAndOneOutsideTheCityAreListedWithWhy', () => {
        const items = [
            scene(),
            scene({ id: 'DS-C', displayId: 'DS-C', resolutionM: 60 }),
            scene({ id: 'DS-O', displayId: 'DS-O', coverage: 0.1 }),
        ];
        const host = shown(excludedRows(contextOf(imageryState({ scenes: ready(items) }))));

        expect(host.querySelector('summary')?.textContent).toBe('Does not show the city');
        expect([...host.querySelectorAll('li')].map((row) => row.textContent.replace(/\s+/g, ' ').trim())).toEqual([
            `DS-C · ${COARSE}`,
            `DS-O · ${OUTSIDE}`,
        ]);
    });

    it('badPath_everyFrameShowsTheCitySoNothingIsListed', () => {
        const host = shown(excludedRows(contextOf(imageryState({ scenes: ready([scene()]) }))));

        expect(host.querySelector('details')).toBeNull();
    });
});

describe('sceneDetail of a frame that does not show the city', () => {
    it.each([
        [{ resolutionM: 60 }, COARSE],
        [{ coverage: 0.05 }, OUTSIDE],
    ])('badPath_%j_saysWhyInsteadOfImport', (overrides, why) => {
        const host = shown(sceneDetail(contextOf(imageryState()), scene({ displayId: 'DS-X', ...overrides })));

        expect(host.querySelector('h2')?.textContent).toBe('DS-X');
        expect(host.querySelector('p')?.textContent.trim()).toBe(why);
        expect(host.querySelector('[data-scene]')).toBeNull();
    });
});

describe('importButton', () => {
    it('badPath_withoutIntentsImportGoesNowhere', async () => {
        const gone: string[] = [];
        const host = shown(importButton(contextOf(imageryState(), gone), scene(), 'DS1035'));

        host.querySelector('hcm-button')?.dispatchEvent(new Event('click'));
        await Promise.resolve();

        expect(host.querySelector('hcm-button')?.getAttribute('variant')).toBe('tonal');
        expect(host.querySelector('.visually-hidden')?.textContent).toBe(' DS1035');
        expect(gone).toEqual([]);
    });
});

describe('logs', () => {
    it('happyPath_aLineWithoutAStepIsItsTimeAndMessage', () => {
        const at = '2026-11-13T09:00:00.000Z';
        const host = shown(
            logs('en', [
                { seq: 1, level: 'info', step: null, message: 'Queued', at },
                { seq: 2, level: 'info', step: 'custom-step', message: 'Started', at },
            ]),
        );
        const when = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(at));

        expect([...host.querySelectorAll('li')].map((row) => row.textContent)).toEqual([
            `${when} · Queued`,
            `${when} · custom-step: Started`,
        ]);
    });

    it('badPath_noLineYetSaysSo', () => {
        expect(shown(logs('en', [])).textContent).toBe('No log lines yet.');
    });
});
