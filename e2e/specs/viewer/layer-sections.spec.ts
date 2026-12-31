import type { ViewerLocale } from '@hcm/shared';
import type { Page } from '@playwright/test';

import { expect, test } from '../../support/test.js';
import { openLayers, openViewer, t, viewer, visibilitySwitch } from '../../support/viewer.js';
import { hasBottomSheets, toDetent } from '../../tour/sheets.js';

// The e2e city has aerial imagery and no historical maps.

const LAYER_LABEL = 'Corona 1966 (e2e)';

function header(page: Page, name: string) {
    return viewer(page).locator('hcm-layer-panel').getByRole('button', { name, exact: true });
}

/** The open section's golden, on the phone and the desktop project that keep one. */
async function matchAerialSection(page: Page, lang: ViewerLocale, project: string) {
    if (!['fn-c360-ro', 'fn-l1440-ro'].includes(project)) {
        return;
    }
    if (hasBottomSheets(page)) {
        await toDetent(page, lang, 'full');
    }
    const section = viewer(page).locator('hcm-layer-panel [data-section="aerial"]');
    await section.scrollIntoViewIfNeeded();
    await expect(section).toHaveScreenshot('aerial-section.png');
}

test(
    'All sections start collapsed and the panel remembers the section a visitor expands',
    { tag: ['@S-V03-HAPPY-LAYER-SECTIONS', '@layer-sections-default'] },
    async ({ page, lang }, testInfo) => {
        await openViewer(page, { lang, hash: '15/44.42700/26.08530' });
        await openLayers(page, lang);
        const sections = viewer(page).locator('hcm-layer-panel [data-section]');
        await expect(sections).toHaveCount(3);
        expect(await sections.evaluateAll((all) => all.map((element) => element.getAttribute('data-section')))).toEqual([
            'pinned',
            'places',
            'aerial',
        ]);
        await expect(header(page, t(lang, 'layers.group.pinned'))).toHaveAttribute('aria-expanded', 'false');
        await expect(header(page, t(lang, 'layers.group.places'))).toHaveAttribute('aria-expanded', 'false');
        const layers = header(page, t(lang, 'layers.group.aerial'));
        await expect(layers).toHaveAttribute('aria-expanded', 'false');
        await expect(visibilitySwitch(page, lang, LAYER_LABEL)).toBeHidden();

        const card = sections.locator('#section-aerial');
        await layers.press('Enter');
        await expect(card).toBeVisible();
        await expect(layers).toHaveAttribute('aria-expanded', 'true');
        await expect(visibilitySwitch(page, lang, LAYER_LABEL)).toBeVisible();

        await matchAerialSection(page, lang, testInfo.project.name);

        await page.reload();
        await openLayers(page, lang);
        await expect(header(page, t(lang, 'layers.group.aerial'))).toHaveAttribute('aria-expanded', 'true');
    },
);

test(
    'With storage blocked the panel still opens with its default sections and the headers still work',
    { tag: ['@S-V03-BAD-LAYER-SECTIONS-NO-STORAGE', '@layer-sections-default'] },
    async ({ page, lang }) => {
        await page.addInitScript(() => {
            Object.defineProperty(window, 'localStorage', {
                get() {
                    throw new DOMException('blocked', 'SecurityError');
                },
            });
        });
        await openViewer(page, { lang, hash: '15/44.42700/26.08530' });
        await openLayers(page, lang);
        const places = header(page, t(lang, 'layers.group.places'));
        await expect(places).toHaveAttribute('aria-expanded', 'false');
        await expect(header(page, t(lang, 'layers.group.aerial'))).toHaveAttribute('aria-expanded', 'false');

        await places.click();
        await expect(places).toHaveAttribute('aria-expanded', 'true');
        const card = viewer(page).locator('hcm-layer-panel #section-places');
        await expect(card).toBeVisible();
        await places.press('Space');
        await expect(card).toBeHidden();
        await expect(places).toHaveAttribute('aria-expanded', 'false');
    },
);
