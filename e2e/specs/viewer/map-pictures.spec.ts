import { twoDatesOf1980, type Json } from '../../fixtures/manifest.js';
import { expect, test } from '../../support/test.js';
import { openViewer, serveManifest, t } from '../../support/viewer.js';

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
        await serveManifest(page, manifest);
        await openViewer(page, { lang });
        const pill = page.getByRole('slider', { name: t(lang, 'timeline.label'), exact: true });
        // The stops newest first (the owner, 2026-11-28): 1980, the map's years 1843 and 1842, then today; 1842 is before today.
        await pill.press('End');
        await pill.press('ArrowLeft');
        await expect(pill).toHaveAttribute('aria-valuetext', new RegExp(t(lang, 'timeline.year', { year: '1842' })));
        const menu = page.locator('hcm-date-menu');
        await pill.press('Enter');
        await expect(menu.getByRole('heading', { name: t(lang, 'photos.filter.map') })).toBeVisible();
        await menu.getByRole('menuitem', { name: 'Blaremberg' }).click();
        const viewer = page.locator('hcm-lightbox');
        await expect(viewer.getByRole('dialog')).toContainText('Archive');
        await viewer.locator('[data-zoom="zoom_in"]').click();
        await viewer.getByRole('button', { name: t(lang, 'action.close') }).click();
        await pill.press('Home');
        await expect(pill).toHaveAttribute('aria-valuetext', new RegExp(t(lang, 'timeline.year', { year: '1980' })));
        await pill.press('Enter');
        await expect(menu.locator('.item').first()).toBeVisible();
        await expect(menu.getByText('Blaremberg')).toHaveCount(0);
    },
);
