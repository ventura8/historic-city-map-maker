import type { Locator, Page } from '@playwright/test';

import { siteManifestData, type Json } from '../../fixtures/manifest.js';
import { expect, test } from '../../support/test.js';
import { callController, openViewer, serveManifest, t, viewer } from '../../support/viewer.js';

/** The Media section of a place's page (behaviours V80 and V82, docs/research/M17-stories.md §12 and §14): its bad paths. */

const PLACE = 'fixture-cladire';
const OTHER_PLACE = 'fixture-cvartal';
const BARE_PLACE = 'fixture-eveniment';
/** The place's two photos in the fixture: one from the street, one these specs turn into an interior photo. */
const STREET_PHOTO = 'uranus-colt-mihai-voda';
const INSIDE_PHOTO = 'mihai-voda-1978';

/** The fixture city with `INSIDE_PHOTO` taken inside, on the third level when `level` says so; two places share the photos. */
function interiorManifest(level?: number): Json {
    const manifest = siteManifestData();
    const inside = { kind: 'interior', title: { ro: 'Sala mare' }, ...(level === undefined ? {} : { level }) };
    manifest['photos'] = (manifest['photos'] as Json[]).map((photo) => (photo['id'] === INSIDE_PHOTO ? { ...photo, ...inside } : photo));
    manifest['pois'] = (manifest['pois'] as Json[]).map((poi) =>
        poi['id'] === OTHER_PLACE ? { ...poi, photoIds: [STREET_PHOTO, INSIDE_PHOTO] } : poi,
    );
    return manifest;
}

async function openPlace(page: Page, id: string, title: RegExp): Promise<Locator> {
    await callController(page, 'openPoi', id);
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    return viewer(page).locator('hcm-poi-detail');
}

test(
    'A place with no media has no Media section, and the kind chosen at one place is not kept for the next',
    { tag: '@S-V80-BAD-NO-MEDIA' },
    async ({ page, lang }) => {
        await serveManifest(page, interiorManifest());
        await openViewer(page, { lang });
        const first = await openPlace(page, PLACE, /Clădire demolată|Demolished building/);
        const ground = first.getByRole('radio', { name: t(lang, 'poi.media.ground') });
        const interior = first.getByRole('radio', { name: t(lang, 'poi.media.interior') });
        await expect(ground).toBeChecked();
        await interior.click();
        await expect(interior).toBeChecked();

        await openPlace(page, OTHER_PLACE, /Cvartal demolat|Demolished block/);
        await expect(ground).toBeChecked();
        await expect(interior).not.toBeChecked();

        const bare = await openPlace(page, BARE_PLACE, /Eveniment|Event/);
        await expect(bare).toContainText(t(lang, 'poi.yearsUnknown'));
        await expect(bare.getByRole('heading', { name: t(lang, 'poi.media') })).toHaveCount(0);
        await expect(bare.getByRole('radio')).toHaveCount(0);
        await expect(bare.locator('.media')).toHaveCount(0);
    },
);

test(
    'A photo of a level that has no plan stays under Interior, with no Plans to choose',
    { tag: '@S-V82-BAD-LEVELS' },
    async ({ page, lang }) => {
        await serveManifest(page, interiorManifest(3));
        await openViewer(page, { lang });
        const card = await openPlace(page, PLACE, /Clădire demolată|Demolished building/);
        await expect(card.getByRole('radio')).toHaveCount(2);
        await expect(card.getByRole('radio', { name: t(lang, 'poi.media.ground') })).toBeChecked();
        await expect(card.getByRole('radio', { name: t(lang, 'poi.media.plans') })).toHaveCount(0);

        await card.getByRole('radio', { name: t(lang, 'poi.media.interior') }).click();
        await card.getByRole('button', { name: t(lang, 'poi.openPhoto', { title: 'Sala mare' }) }).click();
        await expect(page.getByRole('heading', { name: 'Sala mare' })).toBeVisible();
    },
);
