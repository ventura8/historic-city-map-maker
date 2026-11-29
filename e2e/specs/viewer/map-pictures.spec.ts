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
        await pill.press('Home');
        const menu = page.locator('hcm-date-menu');
        if (!(await menu.isVisible())) {
            await pill.press('Enter');
        }
        await expect(menu.getByRole('heading', { name: t(lang, 'photos.filter.map') })).toBeVisible();
        await menu.getByRole('menuitem', { name: 'Blaremberg' }).click();
        const viewer = page.locator('hcm-lightbox');
        await expect(viewer.getByRole('dialog')).toContainText('Archive');
        await viewer.locator('[data-zoom="zoom_in"]').click();
        await viewer.getByRole('button', { name: t(lang, 'action.close') }).click();
        await pill.press('End');
        await pill.press('ArrowLeft');
        if (!(await menu.isVisible())) {
            await pill.press('Enter');
        }
        await expect(menu.locator('.item').first()).toBeVisible();
        await expect(menu.getByText('Blaremberg')).toHaveCount(0);
    },
);
