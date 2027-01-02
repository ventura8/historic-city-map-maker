import { overlaysFromManifest } from '@hcm/shared';
import { html } from 'lit';
import { afterEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';

import { defineUiKit } from '../../src/components/define.js';
import { defineHcmLayerPanel, HcmLayerPanel } from '../../src/viewer/hcm-layer-panel.js';
import { SECTIONS_STORAGE_KEY } from '../../src/viewer/layer-panel-sections.js';
import { cleanup, fixture, nextFrame, part, shadowPart, shadowRootOf, typed } from '../helpers.js';
import { testManifest } from './fixtures.js';

defineUiKit();
defineHcmLayerPanel();

async function panel(): Promise<HcmLayerPanel> {
    await page.viewport(1440, 900);
    localStorage.removeItem(SECTIONS_STORAGE_KEY);
    const manifest = testManifest((raw) => {
        const [layer] = raw['layers'] as Record<string, unknown>[];
        raw['layers'] = Array.from({ length: 8 }, (_, index) => ({ ...layer, id: `scroll-${String(index)}` }));
    });
    const wrapper = await fixture<HTMLElement>(
        html`<div>
            <hcm-layer-panel mode="docked" open .manifest=${manifest} .overlays=${overlaysFromManifest(manifest)}></hcm-layer-panel>
        </div>`,
    );
    wrapper.style.inlineSize = '360px';
    wrapper.style.blockSize = '720px';
    const element = typed(part(wrapper, 'hcm-layer-panel'), HcmLayerPanel);
    await element.updateComplete;
    shadowPart(element, '[data-section="aerial"] .section-toggle').click();
    await element.updateComplete;
    await document.fonts.ready;
    await nextFrame();
    return element;
}

function rowsOf(element: HcmLayerPanel): HTMLElement[] {
    const list = shadowPart(element, '[data-section="aerial"] hcm-overlay-list');
    return Array.from(shadowRootOf(list).querySelectorAll<HTMLElement>('li[data-overlay]'));
}

afterEach(() => {
    localStorage.removeItem(SECTIONS_STORAGE_KEY);
    cleanup();
});

describe('Layers cards in the docked scroll area', () => {
    it('happyPath_everyRowCanBeScrolledFullyAboveTheResetFooter', async () => {
        const element = await panel();
        const body = shadowPart(element, '.body');
        const footer = shadowPart(element, '[slot="actions"]');
        expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
        expect(getComputedStyle(body).overflowY).toBe('auto');
        expect(body.getBoundingClientRect().bottom).toBeLessThanOrEqual(footer.getBoundingClientRect().top - 4);
        const rows = rowsOf(element);
        expect(rows).toHaveLength(8);
        for (const row of rows) {
            row.scrollIntoView({ block: 'center', behavior: 'instant' });
            const box = row.getBoundingClientRect();
            const frame = body.getBoundingClientRect();
            expect(box.top).toBeGreaterThanOrEqual(frame.top + 60);
            expect(box.bottom).toBeLessThanOrEqual(frame.bottom);
        }
    });

    it('badPath_aRowBoundingBoxBelowTheScrollerIsClipped_notPaintedUnderReset', async () => {
        const element = await panel();
        const body = shadowPart(element, '.body');
        const list = shadowPart(element, '[data-section="aerial"] hcm-overlay-list');
        const row = shadowPart(list, 'li[data-overlay="scroll-4"]');
        const frame = body.getBoundingClientRect();
        const original = row.getBoundingClientRect();
        body.scrollTop += original.top + original.height / 2 - frame.bottom - 20;
        const box = row.getBoundingClientRect();
        const root = row.getRootNode() as ShadowRoot;
        expect(box.top).toBeLessThan(frame.bottom);
        expect(box.top + box.height / 2).toBeGreaterThan(frame.bottom);
        const clipped = root.elementFromPoint(box.left + 8, box.top + box.height / 2);
        expect(row.contains(clipped)).toBe(false);
        const painted = root.elementFromPoint(box.left + 8, frame.bottom - 1);
        expect(row.contains(painted)).toBe(true);
    });
});
