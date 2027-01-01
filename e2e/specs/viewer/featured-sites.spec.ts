import { siteManifestData, type Json } from '../../fixtures/manifest.js';
import { mapIdle, renderedFeatureIds } from '../../support/map.js';
import { expect, test } from '../../support/test.js';
import { engineEvents, hashParam, openLayers, openViewer, serveManifest, t, viewer } from '../../support/viewer.js';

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

test(
    'A featured place of a category that is off has its pin, and opens from the list in Layers',
    { tag: ['@S-V24-HAPPY-FEATURED-OFF-CATEGORY', '@S-V24-HAPPY-FEATURED-LIST'] },
    async ({ page, lang }) => {
        const manifest = siteManifestData();
        const [place] = manifest['pois'] as [Json];
        place['featured'] = true;
        const [category] = manifest['poiCategories'] as [Json];
        category['defaultVisible'] = false;
        await serveManifest(page, manifest);
        await openViewer(page, { lang, hash: '15/44.42780/26.08780' });
        await expect.poll(() => renderedFeatureIds(page, 'hcm-poi-featured-sites-')).toEqual(['fixture-cladire']);
        expect(await renderedFeatureIds(page, 'hcm-poi-cladiri-')).toEqual([]);

        await openLayers(page, lang);
        const toggle = page.getByRole('button', { name: t(lang, 'layers.featuredSites'), exact: true });
        const list = page.getByRole('list', { name: t(lang, 'layers.featuredSites'), exact: true });
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await expect(list).toHaveCount(0);
        await toggle.press('Enter');
        await expect(toggle).toHaveAttribute('aria-expanded', 'true');
        // One row, though the place has photos (the Place media category repeats it).
        await expect(list.getByRole('button')).toHaveCount(1);
        await list.getByRole('button').click();
        await expect(viewer(page).locator('hcm-poi-detail')).toBeVisible();
        expect(await engineEvents(page, 'hcm-poi-open')).toEqual([{ poiId: 'fixture-cladire' }]);
    },
);

test('A city without featured places has no empty switch', { tag: '@S-V24-BAD-NO-FEATURED' }, async ({ page, lang }) => {
    await openViewer(page, { lang, hash: '15/44.42780/26.08780&featured=0' });
    await openLayers(page, lang);
    await expect(page.getByRole('switch', { name: t(lang, 'layers.featuredSites'), exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: t(lang, 'layers.featuredSites'), exact: true })).toHaveCount(0);
});
