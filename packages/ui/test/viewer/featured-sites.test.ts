/** The Layers panel's Featured sites: the switch and the list under it (`featured-sites.ts`). */
import { overlaysFromManifest } from '@hcm/shared';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { HCM_LAYER_PANEL_TAG, defineHcmLayerPanel, type HcmLayerPanel } from '../../src/viewer/hcm-layer-panel.js';
import { defineKitDoubles, fireKitEvent, mountElement, recordEvents, shadowQuery } from './doubles.js';
import { testManifest } from './fixtures.js';

function forget(): void {
    localStorage.clear();
}

async function panel(properties: Partial<HcmLayerPanel>): Promise<HcmLayerPanel> {
    const manifest = testManifest();
    return mountElement<HcmLayerPanel>(HCM_LAYER_PANEL_TAG, {
        manifest,
        overlays: overlaysFromManifest(manifest),
        open: true,
        ...properties,
    });
}

describe('the featured places in Layers', () => {
    beforeAll(() => {
        defineKitDoubles();
        defineHcmLayerPanel();
    });
    beforeEach(forget);
    afterEach(forget);

    it('happyPath_featuredPlacesAreAListUnderTheirSwitchCollapsedUntilOpened @S-V24-HAPPY-FEATURED-LIST', async () => {
        const manifest = testManifest();
        const pois = (manifest.pois ?? []).map((poi) => ({ ...poi, featured: true }));
        const element = await panel({ mode: 'docked', manifest: { ...manifest, pois }, featuredSites: true });
        const toggle = shadowQuery(element, '.featured-toggle');
        const list = shadowQuery(element, '#featured-list');
        expect([toggle.getAttribute('aria-expanded'), list.hidden]).toEqual(['false', true]);

        toggle.click();
        await element.updateComplete;
        expect([toggle.getAttribute('aria-expanded'), list.hidden]).toEqual(['true', false]);
        const rows = [...list.querySelectorAll('button')];
        const titles = rows.map((row) => row.querySelector('span')?.textContent ?? '');
        expect(titles).toHaveLength(pois.length);
        expect(titles).toEqual([...titles].sort((a, b) => a.localeCompare(b, 'ro')));

        const opened = recordEvents(element, 'hcm-featured-open');
        rows[0]?.click();
        expect(opened.map((event) => (event as CustomEvent<unknown>).detail)).toEqual([{ poiId: rows[0]?.dataset['place'] }]);
        const switched = recordEvents(element, 'hcm-featured-sites');
        fireKitEvent(shadowQuery(element, '.featured-row hcm-switch'), 'hcm-change', { checked: false });
        expect(switched.map((event) => (event as CustomEvent<unknown>).detail)).toEqual([{ checked: false }]);
    });

    it('badPath_noFeaturedPlaceOrNoMapHasNoRow', async () => {
        const manifest = testManifest();
        const pois = (manifest.pois ?? []).map((poi) => ({ ...poi, featured: false }));
        const none = await panel({ mode: 'docked', manifest: { ...manifest, pois }, featuredSites: true });
        expect(none.shadowRoot?.querySelector('.featured-row')).toBeNull();
        const featured = pois.map((poi) => ({ ...poi, featured: true }));
        const noMap = await panel({ mode: 'docked', manifest: { ...manifest, pois: featured }, featuredSites: null });
        expect(noMap.shadowRoot?.querySelector('.featured-row')).toBeNull();
    });
});
