import { translateMapLabels } from '@hcm/shared/map-labels';
import { E2E_PLAIN_STYLE_ID } from '../../fixtures/world.js';
import { siteManifestData, type Json } from '../../fixtures/manifest.js';
import { expectMapCounts } from '../../support/compare.js';
import { expect, test } from '../../support/test.js';
import { hashParam, openLayers, openViewer, serveManifest } from '../../support/viewer.js';

test('Keyboard toggles modern roads on the existing map', { tag: '@S-V31-HAPPY-TODAY-STREETS' }, async ({ page, lang }) => {
    const manifest = siteManifestData();
    (manifest['city'] as Json)['basemap'] = { style: `mapbox://styles/hcm-e2e/${E2E_PLAIN_STYLE_ID}` };
    await serveManifest(page, manifest);
    await openViewer(page, { lang, hash: '15/44.42700/26.08530' });
    await openLayers(page, lang);
    const toggle = page.getByRole('switch', { name: translateMapLabels(lang, 'mapLabels.todayStreets'), exact: true });
    const copies = () =>
        page.evaluate(() => {
            interface Map {
                isStyleLoaded(): boolean;
                getStyle(): { layers: { id: string }[] };
            }
            const { maps } = (window as unknown as { __hcmE2e: { maps: Map[] } }).__hcmE2e;
            // Right after the reload Mapbox GL throws "Style is not done loading" from getStyle(): no copies counted yet.
            const map = maps[0];
            return map?.isStyleLoaded() === true
                ? map.getStyle().layers.filter(({ id }) => id.startsWith('hcm-today-street-')).length
                : null;
        });
    await toggle.press('Space');
    await expect.poll(copies).toBe(3);
    await expect.poll(() => hashParam(page, 'streets')).toBe('1');
    await page.reload();
    await expect.poll(copies).toBe(3);
    await openLayers(page, lang);
    await toggle.press('Space');
    await expect.poll(copies).toBe(0);
    await expect.poll(() => hashParam(page, 'streets')).toBeNull();
    await expectMapCounts(page, 1, 0);
});

test('An invalid streets value leaves the overlay off', { tag: '@S-V31-BAD-TODAY-STREETS' }, async ({ page, lang }) => {
    await openViewer(page, { lang, hash: '15/44.42700/26.08530&streets=invalid' });
    await openLayers(page, lang);
    const toggle = page.getByRole('switch', { name: translateMapLabels(lang, 'mapLabels.todayStreets'), exact: true });
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
});
