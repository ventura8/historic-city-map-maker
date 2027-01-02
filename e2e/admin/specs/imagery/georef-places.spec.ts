import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';

import { mapIdle, renderedFeatureIds } from '../../../support/map.js';
import { expectStateSound } from '../../../support/state-check.js';
import { adminVisit } from '../../../tour/states.js';
import { ADMIN_LOCK, expect, test } from '../../support/test.js';
import { addPair, georefText, halfOnScanHint, landmark, openGeoreferencer, pairRows, removePair, scanPane, showPane } from './georef.js';
import { readyImagery } from './world.js';

// One admin test at a time: the import that needs points runs in the server's world and reads setup/status.
test.describe.configure({ lock: ADMIN_LOCK });
test.use({ persona: 'owner', mapOwner: 'owner' });

/**
 * Placing points on old Bucharest plans (the owner, 2026-12-02): the reference map names churches and landmarks from zoom 13,
 * "Discard your changes?" is a real modal over full screen, and the page that fills the window gives the panes its height.
 */

interface ZoomMap {
    jumpTo(options: { zoom: number }): void;
}

async function zoomTo(page: Page, zoom: number): Promise<void> {
    await page.evaluate((to) => {
        (window as unknown as { __hcmE2e: { maps: ZoomMap[] } }).__hcmE2e.maps.at(-1)?.jumpTo({ zoom: to });
    }, zoom);
    await mapIdle(page);
}

/** Mapbox Streets v8 answered by the synthetic tile (a street, a river, a church and a shop on every tile). */
async function routeStreets(page: Page): Promise<void> {
    const tile = await readFile(new URL('../../../fixtures/osm-landmarks.mvt', import.meta.url));
    await page.route('**/v4/mapbox.mapbox-streets-v8.json*', (route) =>
        route.fulfill({
            json: {
                tilejson: '2.2.0',
                tiles: ['https://api.mapbox.com/v4/georef-fixture/{z}/{x}/{y}.vector.pbf'],
                vector_layers: ['road', 'waterway', 'poi_label'].map((id) => ({ id, fields: {} })),
            },
        }),
    );
    await page.route('**/v4/georef-fixture/**', (route) => route.fulfill({ body: tile, contentType: 'application/x-protobuf' }));
}

test(
    'The reference map names churches and landmarks from zoom 13, never shops',
    { tag: ['@S-A16-HAPPY-GEOREF-LANDMARKS', '@S-A16-BAD-GEOREF-LANDMARKS-FAR'] },
    async ({ page, lang, adminWorld, mockApiRequest, upstream }) => {
        const imagery = await readyImagery(
            { emulators: adminWorld.emulators, api: mockApiRequest, upstream },
            adminWorld.accounts.owner.uid,
        );
        await imagery.script({ attempts: [{ outcome: 'no-match' }] });
        await routeStreets(page);
        await openGeoreferencer(page, lang);
        await showPane(page, lang, 'map');

        await zoomTo(page, 14);
        // The church is drawn (its dot and its name), the shop on the same tile is not.
        await expect.poll(() => renderedFeatureIds(page, 'georef-landmarks-')).toEqual(['church']);
        await expectStateSound(page, adminVisit('georef.landmarks', lang));

        // Bad: further out than the whole city's streets, no landmark crowds the map.
        await zoomTo(page, 12);
        await expect.poll(() => renderedFeatureIds(page, 'georef-landmarks-')).toEqual([]);
    },
);

/** The shell's "Discard your changes?" and its Keep editing. */
function discardDialog(page: Page, lang: 'ro' | 'en'): ReturnType<Page['getByRole']> {
    return page.getByRole('dialog', { name: georefText(lang, 'adminContent.common.unsavedTitle') });
}

/** The dialog is the topmost thing at its own centre and holds the keyboard's focus. */
async function expectOnTopWithFocus(page: Page, lang: 'ro' | 'en'): Promise<void> {
    const dialog = discardDialog(page, lang);
    await expect(dialog).toBeVisible();
    await expect(dialog).toBeInViewport({ ratio: 1 });
    const onTop = (): Promise<boolean> =>
        dialog.evaluate((element) => {
            const box = element.getBoundingClientRect();
            let hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
            while (hit?.shadowRoot) {
                const inner = hit.shadowRoot.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
                if (inner === null || inner === hit) {
                    break;
                }
                hit = inner;
            }
            return hit !== null && (element === hit || element.contains(hit));
        });
    // The dialog opens while the browser is still leaving full screen: both settle, they are not there at once.
    await expect.poll(onTop, { message: 'the dialog is above the panes' }).toBe(true);
    await expect.poll(() => page.locator('hcm-dialog[open] :focus').count(), { message: 'the focus is in the dialog' }).toBeGreaterThan(0);
}

test(
    '"Discard your changes?" from full screen is a modal on top with the focus',
    { tag: ['@S-A16-HAPPY-GEOREF-FULL-DISCARD', '@S-A16-BAD-GEOREF-FULL-DISCARD-KEEP'] },
    async ({ page, lang, adminWorld, mockApiRequest, upstream }) => {
        const imagery = await readyImagery(
            { emulators: adminWorld.emulators, api: mockApiRequest, upstream },
            adminWorld.accounts.owner.uid,
        );
        await imagery.script({ attempts: [{ outcome: 'no-match' }] });
        await openGeoreferencer(page, lang);
        await removePair(page, lang, 1);
        await expect(pairRows(page, lang)).toHaveCount(3);
        const address = page.url();
        await page.getByRole('button', { name: georefText(lang, 'adminContent.georef.fullScreen') }).click();
        await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null)).toBe(true);

        // The browser's Back with a pair removed and not saved: full screen leaves, the question is on top and takes the keyboard.
        await page.goBack();
        await expectOnTopWithFocus(page, lang);
        await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBeNull();
        await expectStateSound(page, adminVisit('georef.full-discard', lang));

        // Bad: Keep editing stays on the page with the change still there.
        await page
            .locator('hcm-dialog[open]')
            .getByRole('button', { name: georefText(lang, 'adminContent.common.keepEditing') })
            .click();
        await expect(discardDialog(page, lang)).toHaveCount(0);
        expect(page.url()).toBe(address);
        await expect(pairRows(page, lang)).toHaveCount(3);
    },
);

/** The panes' box against the window's height. */
async function panesFill(page: Page): Promise<{ readonly bottomGap: number; readonly share: number }> {
    const box = await page.locator('.panes').boundingBox();
    const height = page.viewportSize()?.height ?? 0;
    return { bottomGap: height - ((box?.y ?? 0) + (box?.height ?? 0)), share: (box?.height ?? 0) / height };
}

/** The scan's own view height (without the map's list, the turn buttons and the notes around it). */
async function viewHeight(page: Page): Promise<number> {
    return (await page.locator('hcm-scan-viewer').boundingBox())?.height ?? 0;
}

test(
    'A page that fills the window gives the scan and the map its full height',
    { tag: ['@S-A16-HAPPY-GEOREF-FULL-WINDOW-HEIGHT', '@S-A16-BAD-GEOREF-FULL-WINDOW-RESIZED'] },
    async ({ page, lang, adminWorld, mockApiRequest, upstream }) => {
        const imagery = await readyImagery(
            { emulators: adminWorld.emulators, api: mockApiRequest, upstream },
            adminWorld.accounts.owner.uid,
        );
        await imagery.script({ attempts: [{ outcome: 'no-match' }] });
        await page.addInitScript(() => {
            Element.prototype.requestFullscreen = () => Promise.reject(new TypeError('denied by a policy'));
        });
        await page.setViewportSize({ width: 1600, height: 1000 });
        await openGeoreferencer(page, lang);
        await page.getByRole('button', { name: georefText(lang, 'adminContent.georef.fullScreen') }).click();
        await expect(page.getByText(georefText(lang, 'adminContent.georef.fullScreenRefused'))).toBeVisible();

        // The panes reach down to the window's bottom edge (they ran 280 px below it) and the scan's view keeps its floor: seven
        // tenths of the window, never under 450 px (it was 170 px at 1455 x 748, 2026-12-03); past that floor the page scrolls.
        await expect.poll(async () => (await panesFill(page)).share).toBeGreaterThan(0.45);
        expect((await panesFill(page)).bottomGap).toBeLessThanOrEqual(24);
        expect(await viewHeight(page)).toBeGreaterThanOrEqual(0.7 * 1000 - 1);

        // Bad: the owner's 1455 x 748 window still gives the scan its floor, the panes to the window's bottom or past it.
        await page.setViewportSize({ width: 1455, height: 748 });
        await expect.poll(async () => viewHeight(page)).toBeGreaterThanOrEqual(Math.max(450, 0.7 * 748) - 1);
        expect((await panesFill(page)).bottomGap).toBeLessThanOrEqual(24);
    },
);

/** The topmost element at a point, through the shadow roots: what a click there reaches. */
async function hitAt(page: Page, x: number, y: number): Promise<string> {
    return page.evaluate(
        ([px, py]) => {
            let hit = document.elementFromPoint(px, py);
            const seen: string[] = [];
            while (hit !== null) {
                seen.push(hit.localName);
                const inner: Element | null = hit.shadowRoot?.elementFromPoint(px, py) ?? null;
                hit = inner === hit ? null : inner;
            }
            return seen.includes('hcm-scan-viewer') ? 'scan' : seen.join('>');
        },
        [x, y] as const,
    );
}

/** The panes' top inside the page that fills the window (the page's own scroll left out). */
async function panesTop(page: Page): Promise<number> {
    return page.locator('.panes').evaluate((panes) => {
        const full = panes.closest('.page');
        return panes.getBoundingClientRect().top - (full?.getBoundingClientRect().top ?? 0) + (full?.scrollTop ?? 0);
    });
}

test(
    'In the full window a click anywhere on the scan places a point, and the panes stay where they are',
    {
        tag: [
            '@S-A16-HAPPY-GEOREF-FULL-WINDOW-CLICKS',
            '@S-A16-BAD-GEOREF-FULL-WINDOW-CLICKS-BELOW',
            '@S-A16-HAPPY-GEOREF-PANES-STAY',
            '@S-A16-BAD-GEOREF-PANES-STAY-SEARCH-NONE',
        ],
    },
    async ({ page, lang, adminWorld, mockApiRequest, upstream }) => {
        const imagery = await readyImagery(
            { emulators: adminWorld.emulators, api: mockApiRequest, upstream },
            adminWorld.accounts.owner.uid,
        );
        await imagery.script({ attempts: [{ outcome: 'no-match' }] });
        // Mapbox's geocoder is an external boundary: mocked, never reached; it finds nothing.
        await page.route('**/search/searchbox/v1/forward?**', (route) => route.fulfill({ json: { features: [] } }));
        await page.addInitScript(() => {
            Element.prototype.requestFullscreen = () => Promise.reject(new TypeError('denied by a policy'));
        });
        await page.setViewportSize({ width: 1455, height: 748 });
        await openGeoreferencer(page, lang);
        await page.getByRole('button', { name: georefText(lang, 'adminContent.georef.fullScreen') }).click();
        await expect(page.getByText(georefText(lang, 'adminContent.georef.fullScreenRefused'))).toBeVisible();
        const top = await panesTop(page);

        // The scan's whole lower band is the scan (2026-12-04: the panes' grid was squeezed, the preview's slider and the pairs'
        // table below were laid over the views as a thin line, and a click there placed nothing).
        const scan = scanPane(page, lang);
        await scan.evaluate((element) => {
            element.scrollIntoView({ block: 'end' });
        });
        const box = (await scan.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
        const band = box.y + box.height - 24;
        for (const share of [0.1, 0.3, 0.5, 0.7, 0.9]) {
            expect(await hitAt(page, box.x + share * box.width, band), `the scan at ${String(share)} of its width`).toBe('scan');
        }
        await page.getByRole('button', { name: georefText(lang, 'adminContent.georef.addPairs') }).click();
        await page.mouse.click(box.x + box.width / 2, band);
        await expect(halfOnScanHint(page, lang)).toBeVisible();
        await page.keyboard.press('Escape');

        // Bad: what follows the panes (the fit's line, the preview) starts below the views, never over them.
        const below = await page.locator('hcm-georef-page p.summary, hcm-georef-page .alert[data-state="too-few"]').first().boundingBox();
        expect(below?.y ?? 0).toBeGreaterThanOrEqual(box.y + box.height);

        // A pair added, then a search that finds nothing (Find a place and its note sit below the panes): their top never moves.
        await addPair(page, lang, landmark(0));
        expect(await panesTop(page)).toBe(top);
        await page.getByRole('searchbox', { name: georefText(lang, 'adminContent.georef.place.label') }).fill('Atlantis');
        await page.getByRole('button', { name: georefText(lang, 'adminContent.georef.place.find'), exact: true }).click();
        await expect(page.getByText(georefText(lang, 'adminContent.georef.place.none', { query: 'Atlantis' }))).toBeVisible();
        expect(await panesTop(page)).toBe(top);
    },
);
