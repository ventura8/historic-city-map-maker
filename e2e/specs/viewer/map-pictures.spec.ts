import type { Page } from '@playwright/test';

import { twoDatesOf1980, type Json } from '../../fixtures/manifest.js';
import { expect, test } from '../../support/test.js';
import { openTimelineCard, openViewer, serveManifest, t } from '../../support/viewer.js';

/** A mouse click at the centre of the timeline's stop labelled `label` (on a phone, in the opened card). */
async function clickStop(page: Page, label: string): Promise<void> {
    await openTimelineCard(page);
    const box = await page.locator('hcm-timeline .stop').filter({ hasText: label }).boundingBox();
    expect(box, `the ${label} stop is on screen`).not.toBeNull();
    await page.mouse.click((box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + (box?.height ?? 0) / 2);
}

test(
    'Map-only years open their dated scans in the zoomable viewer',
    {
        tag: ['@S-V68-HAPPY-MAP-PICTURE', '@S-V68-BAD-MAP-OUTSIDE-RANGE'],
    },
    async ({ page, lang }) => {
        const manifest = twoDatesOf1980();
        const [photo] = manifest['photos'] as [Json];
        manifest['unplaced'] = [
            {
                id: 'blaremberg',
                title: { ro: 'Blaremberg' },
                kind: 'map',
                year: 1842,
                yearEnd: 1843,
                credit: 'Archive',
                license: 'PD',
                links: [],
                image: photo['image'],
            },
        ];
        const [place] = manifest['pois'] as [Json];
        place['featured'] = true;
        const pictures = manifest['unplaced'] as [Json];
        pictures.push({ ...pictures[0], id: 'site-plan', title: { ro: 'Site plan' }, year: 1841, placeIds: [place['id']] });
        await serveManifest(page, manifest);
        await openViewer(page, { lang });
        const pill = page.getByRole('slider', { name: t(lang, 'timeline.label'), exact: true });
        await pill.press('Home');
        const menu = page.locator('hcm-date-menu');
        await pill.press('Enter');
        await expect(menu.getByRole('heading', { name: t(lang, 'photos.filter.map') })).toBeVisible();
        await expect(menu.getByRole('menuitem', { name: 'Site plan' })).toHaveCount(0);
        await expect(page.locator('hcm-timeline .stop').filter({ hasText: '1841' })).toHaveCount(0);
        await menu.getByRole('menuitem', { name: 'Blaremberg' }).click();
        const viewer = page.locator('hcm-lightbox');
        await expect(viewer.getByRole('dialog')).toContainText('Archive');
        await viewer.locator('[data-zoom="zoom_in"]').click();
        await viewer.getByRole('button', { name: t(lang, 'action.close') }).click();
        await pill.press('End');
        await pill.press('ArrowLeft');
        await pill.press('Enter');
        await expect(menu.locator('.item').first()).toBeVisible();
        await expect(menu.getByText('Blaremberg')).toHaveCount(0);
    },
);

test(
    'One click on a layer year while a picture-only year is open closes the menu and selects that year',
    {
        tag: ['@S-V68-HAPPY-OUTSIDE-CLICK-PICKS-YEAR', '@S-V68-BAD-OUTSIDE-CLICK-EMPTY'],
    },
    async ({ page, lang }) => {
        const manifest = twoDatesOf1980();
        const [photo] = manifest['photos'] as [Json];
        manifest['unplaced'] = [
            {
                id: 'blaremberg',
                title: { ro: 'Blaremberg' },
                kind: 'map',
                year: 1842,
                credit: 'Archive',
                license: 'PD',
                links: [],
                image: photo['image'],
            },
        ];
        await serveManifest(page, manifest);
        await openViewer(page, { lang });
        const pill = page.getByRole('slider', { name: t(lang, 'timeline.label'), exact: true });
        const menu = page.locator('hcm-date-menu');
        const mapsHeading = menu.getByRole('heading', { name: t(lang, 'photos.filter.map') });
        // A click on the picture-only year opens its modal menu (Enter opens a peek, without the scrim the bug needs).
        await clickStop(page, '1842');
        await expect(mapsHeading).toBeVisible();

        await clickStop(page, '1980');

        await expect(mapsHeading, 'the picture menu closed').toBeHidden();
        await expect(pill).toHaveAttribute('aria-valuetext', new RegExp(t(lang, 'timeline.year', { year: '1980' })));

        // Bad: a click on the empty map closes the menu and changes no year.
        await clickStop(page, '1842');
        await expect(mapsHeading).toBeVisible();
        const before = await pill.getAttribute('aria-valuetext');
        await page.mouse.click(20, 200);
        await expect(mapsHeading).toBeHidden();
        await expect(pill).toHaveAttribute('aria-valuetext', before ?? '');
    },
);
