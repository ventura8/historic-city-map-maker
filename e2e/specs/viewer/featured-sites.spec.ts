import { siteManifestData, type Json } from '../../fixtures/manifest.js';
import { mapIdle, renderedFeatureIds } from '../../support/map.js';
import { expect, test } from '../../support/test.js';
import { hashParam, openLayers, openViewer, serveManifest, t } from '../../support/viewer.js';

test('Featured sites can be hidden across reloads', { tag: '@S-V24-HAPPY-FEATURED' }, async ({ page, lang }) => {
    const manifest = siteManifestData();
    const [place] = manifest['pois'] as [Json];
    place['featured'] = true;
    await serveManifest(page, manifest);
    await openViewer(page, { lang, hash: '15/44.42780/26.08780' });
    const ids = () => renderedFeatureIds(page, 'hcm-poi-');
    await expect.poll(ids).toContain('fixture-cladire');
    await openLayers(page, lang);
    const toggle = page.getByRole('switch', { name: t(lang, 'layers.featuredSites'), exact: true });
    await toggle.press('Space');
    await expect.poll(() => hashParam(page, 'featured')).toBe('0');
    await page.reload();
    await mapIdle(page);
    await expect.poll(ids).toContain('fixture-cvartal');
    await expect.poll(ids).not.toContain('fixture-cladire');
    await openLayers(page, lang);
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await toggle.press('Space');
    await expect.poll(ids).toContain('fixture-cladire');
});

test('A city without featured places has no empty switch', { tag: '@S-V24-BAD-NO-FEATURED' }, async ({ page, lang }) => {
    await openViewer(page, { lang, hash: '15/44.42780/26.08780&featured=0' });
    await openLayers(page, lang);
    await expect(page.getByRole('switch', { name: t(lang, 'layers.featuredSites'), exact: true })).toHaveCount(0);
});
