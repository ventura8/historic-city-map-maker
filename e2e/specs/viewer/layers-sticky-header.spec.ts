import type { Locator, Page } from '@playwright/test';

import { manyAerialPhotos } from '../../fixtures/manifest.js';
import { expect, test } from '../../support/test.js';
import { openLayers, openViewer, serveManifest, t, viewer, visibilitySwitch } from '../../support/viewer.js';

/**
 * The Layers panel's sticky section headers (the owner, 2026-12-02: long lists): an expanded section's header stays at the
 * top of the panel's scroller while its rows scroll under it, and a row the keyboard reaches is never hidden behind it.
 * The city gets 30 more aerial photos, so the Aerial and satellite photos section is longer than any pane or sheet.
 */

const EXTRA_PHOTOS = 30;

function header(page: Page, name: string): Locator {
    return viewer(page).locator('hcm-layer-panel').getByRole('button', { name, exact: true });
}

/**
 * Scrolls the header's scroller (the docked pane's body or the modal sheet's content) by `by` px, then returns the header's
 * distance below the scroller's top and whether the header is the topmost element at its own centre.
 */
async function scrollAndMeasure(toggle: Locator, by = 0): Promise<{ offset: number; onTop: boolean }> {
    return toggle.evaluate((element, delta) => {
        let node: Element | null = element;
        while (node !== null && !(node !== element && /(auto|scroll)/u.test(getComputedStyle(node).overflowY))) {
            const root = node.getRootNode();
            node = node.assignedSlot ?? node.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
        }
        node?.scrollBy({ top: delta });
        const box = element.getBoundingClientRect();
        const top = node === null ? 0 : node.getBoundingClientRect().top;
        const hit = (element.getRootNode() as ShadowRoot).elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return { offset: Math.round(box.top - top), onTop: hit !== null && element.contains(hit) };
    }, by);
}

async function openLongList(page: Page, lang: Parameters<typeof t>[0]): Promise<Locator> {
    await serveManifest(page, manyAerialPhotos(EXTRA_PHOTOS));
    await openViewer(page, { lang, hash: '15/44.42700/26.08530' });
    await openLayers(page, lang);
    const aerial = header(page, t(lang, 'layers.group.aerial'));
    if ((await aerial.getAttribute('aria-expanded')) === 'false') {
        await aerial.click();
    }
    await expect(aerial).toHaveAttribute('aria-expanded', 'true');
    return aerial;
}

test(
    'An expanded section header stays at the top of the panel while its long list scrolls under it',
    { tag: ['@S-V03-HAPPY-LAYERS-STICKY-HEADER'] },
    async ({ page, lang }) => {
        const aerial = await openLongList(page, lang);
        const places = header(page, t(lang, 'layers.group.places'));
        await expect(viewer(page).getByText('Aerial 1969 (e2e)', { exact: true })).toBeAttached();

        await scrollAndMeasure(aerial, 100_000);
        await scrollAndMeasure(aerial, -400);
        await expect.poll(async () => scrollAndMeasure(aerial)).toEqual({ offset: 0, onTop: true });
        await expect(aerial).toBeInViewport();
        // The Places header handed over: its section scrolled away with its last row.
        expect((await scrollAndMeasure(places)).offset).toBeLessThan(0);

        await aerial.focus();
        await page.keyboard.press('Enter');
        await expect(aerial).toHaveAttribute('aria-expanded', 'false');
        await expect(aerial).toBeFocused();
    },
);

test(
    'A row the keyboard reaches under a stuck header is scrolled below the header, never hidden behind it',
    { tag: ['@S-V03-BAD-LAYERS-STICKY-HEADER-FOCUS'] },
    async ({ page, lang }) => {
        const aerial = await openLongList(page, lang);
        await scrollAndMeasure(aerial, 100_000);
        const row = visibilitySwitch(page, lang, 'Aerial 1945 (e2e)');
        await row.focus();
        await expect(row).toBeFocused();
        await expect.poll(async () => scrollAndMeasure(aerial)).toMatchObject({ onTop: true });
        const headerBox = await aerial.boundingBox();
        const rowBox = await row.boundingBox();
        expect(rowBox?.y ?? 0).toBeGreaterThanOrEqual((headerBox?.y ?? 0) + (headerBox?.height ?? 0) - 1);
    },
);
