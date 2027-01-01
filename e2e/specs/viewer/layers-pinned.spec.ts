import { translateMapLabels } from '@hcm/shared/map-labels';
import type { Locale } from '@hcm/shared';
import type { Page } from '@playwright/test';

import { siteManifestData, type Json } from '../../fixtures/manifest.js';
import { E2E_PLAIN_STYLE_ID } from '../../fixtures/world.js';
import { mapIdle } from '../../support/map.js';
import { sitePath } from '../../support/site.js';
import { expect, test } from '../../support/test.js';
import { hashParam, openLayers, openViewer, serveManifest, t, viewer, waitForEngineEvent } from '../../support/viewer.js';

/**
 * Compare, Street names and POIs stay pinned at the top of Layers while the overlay list scrolls (owner, 2026-11-10).
 */

async function bootWide(page: Page, lang: Locale): Promise<void> {
    await page.setViewportSize({ width: 1680, height: 720 });
    await page.goto(sitePath('bucharest', { lang, hash: '15/44.42700/26.08530&layers=e2e-1966' }));
    await waitForEngineEvent(page, 'hcm-ready');
    await mapIdle(page);
}

/** Scrolls the list's own scroller (the nearest scrolling ancestor, across shadow roots) to its end; its scrollTop. */
function scrollToEnd(element: Element): number {
    for (let node: Node | null = element; node !== null; node = node.parentNode ?? (node instanceof ShadowRoot ? node.host : null)) {
        if (node instanceof HTMLElement && node.scrollHeight > node.clientHeight && getComputedStyle(node).overflowY === 'auto') {
            node.scrollTop = node.scrollHeight;
            return node.scrollTop;
        }
    }
    return 0;
}

test(
    'Compare and map-label switches sit above the overlay list and scroll away with it, covering no row',
    { tag: '@S-V03-HAPPY-LAYERS-PINNED' },
    async ({ page, lang }) => {
        await bootWide(page, lang);
        const pane = viewer(page).locator('.pane.leading hcm-layer-panel');
        const compare = pane.getByRole('button', { name: t(lang, 'compare.open'), exact: true });
        const streets = pane.getByRole('switch', { name: translateMapLabels(lang, 'mapLabels.streets'), exact: true });
        const list = pane.locator('hcm-overlay-list').last();

        await expect(compare).toBeVisible();
        await expect(streets).toBeVisible();
        const compareBox = await compare.boundingBox();
        const listBox = await list.boundingBox();
        expect((compareBox?.y ?? 0) < (listBox?.y ?? 0), 'Compare sits above the overlay list').toBe(true);
        // Compare starts at the rows' inline inset and keeps the pane's 12 px section gap above the next switches (owner,
        // 2026-11-14): Today's streets since 028e36c2a, then Map labels, each a .labels block.
        const labelsBox = await pane.locator('.labels').first().boundingBox();
        const streetsRow = await pane.locator('.labels li').first().boundingBox();
        expect(Math.abs((compareBox?.x ?? 0) - (streetsRow?.x ?? -9)), 'Compare and the rows share one inline inset').toBeLessThan(1);
        const gap = (labelsBox?.y ?? 0) - ((compareBox?.y ?? 0) + (compareBox?.height ?? 0));
        expect(Math.abs(gap - 12), 'Compare keeps the 12 px section gap below').toBeLessThan(1);

        const scrolled = await list.evaluate(scrollToEnd);
        // No longer sticky (the owner, 2026-11-22): the strip scrolls away, so no row slides under it.
        const after = await compare.boundingBox();
        expect(scrolled, 'the pane scrolls').toBeGreaterThan(0);
        expect(Math.abs((after?.y ?? 0) - ((compareBox?.y ?? 0) - scrolled)), 'Compare scrolls with the list').toBeLessThan(2);
    },
);

test(
    'With no historical layers and a custom basemap, Layers has no pinned strip',
    { tag: '@S-V03-BAD-LAYERS-NO-PINNED' },
    async ({ page, lang }) => {
        const manifest = siteManifestData();
        (manifest['city'] as Json)['basemap'] = { style: `mapbox://styles/hcm-e2e/${E2E_PLAIN_STYLE_ID}` };
        manifest['layers'] = [];
        await serveManifest(page, manifest);
        await openViewer(page, { lang, hash: '15/44.42700/26.08530' });
        await openLayers(page, lang);

        await expect(page.getByRole('button', { name: t(lang, 'compare.open'), exact: true })).toHaveCount(0);
        await expect(page.getByRole('group', { name: translateMapLabels(lang, 'mapLabels.group'), exact: true })).toHaveCount(0);
        // The strip holds the Photos switch (2026-11-16) and Today's streets, which any basemap offers (028e36c2a): nothing
        // of Compare, Map labels or a pinned category.
        const strip = viewer(page).locator('hcm-layer-panel .pinned .section-body');
        await expect(strip.locator('> :not(hcm-photos-control)')).toHaveCount(1);
        await expect(strip.getByRole('switch', { name: translateMapLabels(lang, 'mapLabels.todayStreets'), exact: true })).toBeVisible();
        await expect(viewer(page).locator('hcm-layer-panel .pinned hcm-photos-control')).toBeVisible();
        await expect(viewer(page).locator('hcm-overlay-list').first()).toBeVisible();
    },
);

test(
    "On a phone's bottom sheet the strip scrolls with the list, so nothing the focus reaches sits under it",
    { tag: '@S-V03-BAD-LAYERS-PINNED-PHONE' },
    async ({ page, lang }) => {
        await page.setViewportSize({ width: 360, height: 800 });
        await openViewer(page, { lang, hash: '15/44.42700/26.08530&layers=e2e-1966' });
        await openLayers(page, lang);
        const panel = viewer(page).locator('hcm-layer-panel');
        const compare = panel.getByRole('button', { name: t(lang, 'compare.open'), exact: true });
        await expect(compare).toBeVisible();
        const reset = panel.getByRole('button', { name: t(lang, 'layers.reset'), exact: true });
        await expect(reset).toBeInViewport();
        // Measured once the sheet has slid in: read on its way, Reset seemed to move with the list.
        const box = panel.locator('hcm-sheet section.sheet');
        await expect.poll(() => box.evaluate((element) => element.getAnimations().length), 'the sheet has settled').toBe(0);
        const resetBox = await reset.boundingBox();
        const before = await compare.boundingBox();

        await panel.locator('hcm-sheet').evaluate((sheet) => {
            const scroller = sheet.shadowRoot?.querySelector('.content');
            if (scroller instanceof HTMLElement) {
                scroller.scrollTop = scroller.scrollHeight;
            }
        });
        await expect
            .poll(async () => (await compare.boundingBox())?.y ?? -1, 'Compare scrolls away with the list')
            .toBeLessThan((before?.y ?? 0) - 40);

        expect(await reset.boundingBox()).toEqual(resetBox);
        const last = panel.getByRole('switch').last();
        await last.focus();
        // The focus scrolls the sheet's list to the switch: measured while it still moved, its centre was off the page
        // (`elementFromPoint` found nothing, lesson 811), so the hit is read again until the list has settled.
        const hit = async (): Promise<string> => {
            const box = await last.boundingBox();
            return page.evaluate(
                ({ x, y }) => {
                    let element = document.elementFromPoint(x, y);
                    while (element?.shadowRoot) {
                        const inner = element.shadowRoot.elementFromPoint(x, y);
                        if (inner === null || inner === element) {
                            break;
                        }
                        element = inner;
                    }
                    return element?.getAttribute('role') ?? element?.tagName.toLowerCase() ?? '';
                },
                { x: (box?.x ?? 0) + (box?.width ?? 0) / 2, y: (box?.y ?? 0) + (box?.height ?? 0) / 2 },
            );
        };
        await expect.poll(hit, { message: 'the focused switch is the element under its own centre' }).toBe('switch');
    },
);

test(
    'Reset restores the layer switches and clears the photo window from the link',
    { tag: '@S-V03-HAPPY-RESET' },
    async ({ page, lang }) => {
        await openViewer(page, { lang, hash: '15/44.42700/26.08530&layers=e2e-1966&near=10' });
        await openLayers(page, lang);
        const toggle = page.getByRole('switch', { name: t(lang, 'layers.toggle', { name: 'Corona 1966 (e2e)' }), exact: true });
        await expect(toggle).toBeChecked();
        const reset = page.getByRole('button', { name: t(lang, 'layers.reset'), exact: true });
        await expect(reset).toBeInViewport();
        await reset.click();
        await expect(toggle).not.toBeChecked();
        await expect.poll(() => hashParam(page, 'layers')).toBeNull();
        await expect.poll(() => hashParam(page, 'near')).toBeNull();
    },
);

test('Reset still clears photo filters in a city without historical layers', { tag: '@S-V03-BAD-RESET-EMPTY' }, async ({ page, lang }) => {
    const manifest = siteManifestData();
    manifest['layers'] = [];
    await serveManifest(page, manifest);
    await openViewer(page, { lang, hash: '15/44.42700/26.08530&near=25' });
    await openLayers(page, lang);
    await page.getByRole('button', { name: t(lang, 'layers.reset'), exact: true }).click();
    await expect.poll(() => hashParam(page, 'near')).toBeNull();
    await expect(page.getByRole('button', { name: t(lang, 'photosScope.options'), exact: true })).toBeVisible();
});
