import type { ViewerLocale } from '@hcm/shared';
import type { Page } from '@playwright/test';

import { siteManifestData, type Json } from '../../fixtures/manifest.js';
import { mapFacts, mapIdle, renderedFeatureIds } from '../../support/map.js';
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

/** The fixture's first place, featured, with `bounds` as its plan's extent (none: no plan). */
function placeWithPlan(bounds: readonly (readonly [number, number])[] | null): Json {
    const manifest = siteManifestData();
    const [place] = manifest['pois'] as [Json];
    place['featured'] = true;
    place['geometry'] = { type: 'Point', coordinates: [26.0965, 44.4145] };
    if (bounds !== null) {
        const [layer] = manifest['layers'] as [Json];
        Object.assign(layer, { placeIds: [place['id']], bounds });
    }
    return manifest;
}

async function openFeatured(page: Page, lang: ViewerLocale): Promise<void> {
    await openLayers(page, lang);
    await page.getByRole('button', { name: t(lang, 'layers.featuredSites'), exact: true }).press('Enter');
    await page
        .getByRole('list', { name: t(lang, 'layers.featuredSites'), exact: true })
        .getByRole('button')
        .click();
    await expect(viewer(page).locator('hcm-poi-detail')).toBeVisible();
    await expect.poll(async () => (await mapFacts(page)).moving).toBe(false);
}

test(
    'A featured place opens with its whole plan beside its page, zoomed out from a closer view',
    { tag: '@S-V24-HAPPY-FEATURED-FIT' },
    async ({ page, lang }) => {
        const [west, south, east, north] = [26.0915, 44.4085, 26.1014, 44.4205];
        await serveManifest(
            page,
            placeWithPlan([
                [west, south],
                [east, north],
            ]),
        );
        await openViewer(page, { lang, hash: '19/44.42780/26.08780' });
        await openFeatured(page, lang);

        const { center, zoom } = await mapFacts(page);
        const size = page.viewportSize() ?? { width: 0, height: 0 };
        const world = 512 * 2 ** zoom;
        const y = (lat: number): number => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI);
        // The plan's top and bottom edges, and its width, in CSS px from the map's middle: on screen, and not a speck.
        expect((y(north) - y(center[1])) * world, 'its top is on the screen').toBeLessThan(size.height / 2);
        expect((y(center[1]) - y(south)) * world, 'its foot is on the screen').toBeLessThan(size.height / 2);
        expect(((east - west) / 360) * world, 'it is no wider than the screen').toBeLessThan(size.width);
        expect((y(north) - y(south)) * world, 'it is large enough to read').toBeGreaterThan(Math.min(size.height, size.width) / 5);
    },
);

test('A featured place without a plan or a shape opens at street level', { tag: '@S-V24-BAD-FEATURED-NO-PLAN' }, async ({ page, lang }) => {
    await serveManifest(page, placeWithPlan(null));
    await openViewer(page, { lang, hash: '12/44.42780/26.08780' });
    await openFeatured(page, lang);
    expect((await mapFacts(page)).zoom).toBeCloseTo(17, 1);
});
