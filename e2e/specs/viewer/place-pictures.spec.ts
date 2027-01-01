import type { Page } from '@playwright/test';

import { siteManifestData, type Json } from '../../fixtures/manifest.js';
import { screenPointOf, type LngLat } from '../../support/map.js';
import { expect, test } from '../../support/test.js';
import { callController, engineEvents, hashParam, openViewer, serveManifest, t, viewer } from '../../support/viewer.js';

/**
 * A place's scanned maps on its page, and a featured place's pin over the photos taken at it (the owner, 2027-01-01:
 * the ten map pictures of Cișmigiu, Parcul Carol, Hala Matache and Hotelul Dunărea; Hala Matache's pin under a photo).
 */

const PLACE = 'fixture-cladire';
const PLACE_AT: LngLat = [26.0872, 44.4285];
const PLACE_VIEW = '17/44.42850/26.08720';

/** The fixture city with a 1906 plan of the place and a plan of another place, both only as pictures. */
function picturesManifest(): Json {
    const manifest = siteManifestData();
    const [photo] = manifest['photos'] as [Json];
    const picture = { kind: 'map', year: 1906, credit: 'Archive', license: 'PD', links: [], image: photo['image'] };
    manifest['unplaced'] = [
        { ...picture, id: 'site-plan', title: { ro: 'Site plan' }, placeIds: [PLACE] },
        { ...picture, id: 'other-plan', title: { ro: 'Other plan' }, placeIds: ['fixture-strada'] },
    ];
    return manifest;
}

/** The fixture city with a photo at the place's own coordinates; the place is featured or not. */
function photoOverPlace(featured: boolean): { readonly manifest: Json; readonly photoId: unknown } {
    const manifest = siteManifestData();
    const [photo] = manifest['photos'] as [Json];
    photo['location'] = { lng: PLACE_AT[0], lat: PLACE_AT[1] };
    const pois = manifest['pois'] as Json[];
    manifest['pois'] = pois.map((poi) => (poi['id'] === PLACE ? { ...poi, featured } : poi));
    return { manifest, photoId: photo['id'] };
}

async function clickPlace(page: Page): Promise<void> {
    const point = await screenPointOf(page, PLACE_AT);
    await page.mouse.click(point.x, point.y);
}

test(
    "A place's page lists its scanned maps; one opens full size and closing it returns to the place",
    { tag: ['@S-V80-HAPPY-PLACE-PICTURE', '@S-V80-BAD-PICTURE-ELSEWHERE'] },
    async ({ page, lang }) => {
        await serveManifest(page, picturesManifest());
        await openViewer(page, { lang });
        await callController(page, 'openPoi', PLACE);
        const card = viewer(page).locator('hcm-poi-detail');
        await card.getByRole('radio', { name: t(lang, 'poi.media.maps') }).click();
        // Bad: the plan of another place is not listed here.
        await expect(card.locator('.maps button')).toHaveCount(1);
        const picture = card.getByRole('button', { name: t(lang, 'poi.openPhoto', { title: 'Site plan' }) });
        await expect(picture).toContainText('1906');
        await picture.click();

        const full = page.locator('hcm-lightbox');
        await expect(full.getByRole('dialog')).toContainText('Archive');
        await expect.poll(() => hashParam(page, 'photo')).toBe('site-plan');
        await full.getByRole('button', { name: t(lang, 'action.close') }).click();
        await expect(full.getByRole('dialog')).toHaveCount(0);
        await expect(picture).toBeVisible();
        await expect.poll(() => hashParam(page, 'photo')).toBeNull();

        // Bad: a plan of another place, opened from outside its page, closes to the map.
        await callController(page, 'openPhoto', 'other-plan');
        await expect(full.getByRole('dialog')).toBeVisible();
        await full.getByRole('button', { name: t(lang, 'action.close') }).click();
        await expect(card).toHaveCount(0);
    },
);

test(
    'A featured place with a photo at its coordinates opens from its pin',
    { tag: '@S-V24-HAPPY-FEATURED-OVER-PHOTO' },
    async ({ page, lang }) => {
        await serveManifest(page, photoOverPlace(true).manifest);
        await openViewer(page, { lang, hash: PLACE_VIEW });
        await clickPlace(page);
        await expect(viewer(page).locator('hcm-poi-detail')).toBeVisible();
        expect(await engineEvents(page, 'hcm-poi-open')).toEqual([{ poiId: PLACE }]);
    },
);

test(
    'An ordinary place stays under a photo at its coordinates, which opens',
    { tag: '@S-V24-BAD-ORDINARY-UNDER-PHOTO' },
    async ({ page, lang }) => {
        const { manifest, photoId } = photoOverPlace(false);
        await serveManifest(page, manifest);
        await openViewer(page, { lang, hash: PLACE_VIEW });
        await clickPlace(page);
        await expect.poll(() => engineEvents(page, 'hcm-photo-open')).toEqual([{ photoId }]);
        expect(await engineEvents(page, 'hcm-poi-open')).toEqual([]);
    },
);
