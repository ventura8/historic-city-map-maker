import type { Page } from '@playwright/test';

import { expectStateSound } from '../../../support/state-check.js';
import { mapFacts, mapIdle } from '../../../support/map.js';
import { adminVisit } from '../../../tour/states.js';
import { ADMIN_LOCK, expect, test } from '../../support/test.js';
import { georefText, openGeoreferencer, removePair, showPane } from './georef.js';
import { readyImagery } from './world.js';

// One admin test at a time: the import that needs points runs in the server's world and reads setup/status.
test.describe.configure({ lock: ADMIN_LOCK });
test.use({ persona: 'owner', mapOwner: 'owner' });

/**
 * The georeferencer's reference map and pins in live use (2026-12-02): a long drag moved the map tens of kilometres on, the −
 * stopped before the whole city fitted, each pair's error was only in the table, and the panes started below the fold.
 */

interface ProbeMap {
    getMinZoom(): number;
    getContainer(): HTMLElement;
    project(lngLat: readonly [number, number]): { x: number; y: number };
}

/** Where the map's container sits on the page, and where a place lands in it now. */
async function mapBox(page: Page): Promise<{ x: number; y: number; width: number; height: number }> {
    return page.evaluate(() => {
        const map = (window as unknown as { __hcmE2e: { maps: ProbeMap[] } }).__hcmE2e.maps.at(-1);
        if (map === undefined) {
            throw new Error('no map on the page');
        }
        const box = map.getContainer().getBoundingClientRect();
        return { x: box.x, y: box.y, width: box.width, height: box.height };
    });
}

async function projected(page: Page, at: readonly [number, number]): Promise<{ x: number; y: number }> {
    return page.evaluate((lngLat) => {
        const map = (window as unknown as { __hcmE2e: { maps: ProbeMap[] } }).__hcmE2e.maps.at(-1);
        if (map === undefined) {
            throw new Error('no map on the page');
        }
        return map.project(lngLat);
    }, at);
}

test(
    'A long drag moves the map as far as the pointer went, and − zooms out to the whole city',
    { tag: ['@S-A16-HAPPY-GEOREF-MAP-STEADY-DRAG', '@S-A16-BAD-GEOREF-MAP-ZOOM-FLOOR'] },
    async ({ page, lang, adminWorld, mockApiRequest, upstream }) => {
        const imagery = await readyImagery(
            { emulators: adminWorld.emulators, api: mockApiRequest, upstream },
            adminWorld.accounts.owner.uid,
        );
        await imagery.script({ attempts: [{ outcome: 'no-match' }] });
        // A mouse drag, as on a desktop (the phone's one pane at a time is S-A122's).
        await page.setViewportSize({ width: 1440, height: 900 });
        await openGeoreferencer(page, lang);
        await showPane(page, lang, 'map');
        await page.locator('.map-pane').scrollIntoViewIfNeeded();
        await mapIdle(page);
        const box = await mapBox(page);
        const start = { x: box.x + box.width / 2 + 150, y: box.y + box.height / 2 };
        const before = (await mapFacts(page)).center;

        // A fast 300 px drag to the left: the place under the pointer stays under it, nothing throws the map further on.
        await page.mouse.move(start.x, start.y);
        await page.mouse.down();
        for (let step = 1; step <= 6; step += 1) {
            await page.mouse.move(start.x - step * 50, start.y);
        }
        await page.mouse.up();
        await mapIdle(page);
        const moved = await projected(page, before);
        expect(Math.abs(moved.x - (box.width / 2 - 300))).toBeLessThan(20);

        // − down to the floor: below the admin maps' 9 (a whole city and its surroundings), and no further than 8.
        const zoomOut = page.locator('.map-pane').getByRole('button', { name: georefText(lang, 'adminContent.map.zoomOut'), exact: true });
        for (let step = 0; step < 8; step += 1) {
            await zoomOut.click();
            await mapIdle(page);
        }
        expect((await mapFacts(page)).zoom).toBeLessThan(9);
        expect((await mapFacts(page)).zoom).toBeGreaterThanOrEqual(8);
    },
);

test(
    "Each pair's error is shown at its pin",
    { tag: ['@S-A16-HAPPY-GEOREF-PIN-ERROR', '@S-A16-BAD-GEOREF-PIN-ERROR-NONE'] },
    async ({ page, lang, adminWorld, mockApiRequest, upstream }) => {
        const imagery = await readyImagery(
            { emulators: adminWorld.emulators, api: mockApiRequest, upstream },
            adminWorld.accounts.owner.uid,
        );
        await imagery.script({ attempts: [{ outcome: 'no-match' }] });
        await openGeoreferencer(page, lang);
        const viewer = page.locator('hcm-scan-viewer');
        // The four corner pairs give a fit: each pin carries its error in metres, drawn beside it.
        await expect
            .poll(() =>
                viewer.evaluate((element) => (element as unknown as { markers: { error?: string }[] }).markers.map((m) => m.error ?? '')),
            )
            .toEqual(expect.arrayContaining([expect.stringMatching(/^\d+ m$/u)]));
        // Bad: with two pairs left there is no fit, so no pin shows an error.
        await removePair(page, lang, 1);
        await removePair(page, lang, 1);
        await expect
            .poll(() =>
                viewer.evaluate((element) => (element as unknown as { markers: { error?: string }[] }).markers.map((m) => m.error ?? '')),
            )
            .toEqual(['', '']);
    },
);

test(
    'The scan and the map start in the first screen',
    { tag: ['@S-A16-HAPPY-GEOREF-PANES-IN-VIEW', '@S-A16-BAD-GEOREF-PANES-IN-VIEW-SHORT'] },
    async ({ page, lang, adminWorld, mockApiRequest, upstream }) => {
        const imagery = await readyImagery(
            { emulators: adminWorld.emulators, api: mockApiRequest, upstream },
            adminWorld.accounts.owner.uid,
        );
        await imagery.script({ attempts: [{ outcome: 'no-match' }] });
        // A desktop window (the phone's one pane at a time is S-A122's): the panes' top half on the first screen.
        await page.setViewportSize({ width: 1440, height: 900 });
        await openGeoreferencer(page, lang);
        const height = 900;
        const panes = await page.locator('.panes').boundingBox();
        // The panes' top half is on the first screen without scrolling (they began below the fold, 2026-12-02).
        expect((panes?.y ?? height) + (panes?.height ?? 0) / 2).toBeLessThan(height);
        // Bad: a shorter laptop window still shows the panes' top on the first screen.
        await page.setViewportSize({ width: 1366, height: 768 });
        await page.evaluate(() => {
            window.scrollTo(0, 0);
        });
        expect((await page.locator('.panes').boundingBox())?.y ?? 768).toBeLessThan(768 - 120);
    },
);

const GEOCODER = '**/search/searchbox/v1/forward?**';
/** What Mapbox's Search Box answers: a square, or a landmark by its own name (a Search Box feature has only `mapbox_id`). */
const PLACES = {
    found: [
        { id: 'unirii', geometry: { coordinates: [26.1027, 44.4268] }, properties: { name: 'Piața Unirii', place_formatted: 'București' } },
    ],
    landmark: [
        { geometry: { coordinates: [26.0717, 44.4318] }, properties: { name: 'Muzeul Național Cotroceni', mapbox_id: 'poi.cotroceni' } },
        {
            geometry: { coordinates: [26.0742, 44.4335] },
            properties: { name: 'Șoseaua Cotroceni', mapbox_id: 'street.cotroceni', place_formatted: 'București' },
        },
    ],
} as const;

test(
    'Find a place takes the map to a street found in the city',
    {
        tag: [
            '@S-A16-HAPPY-GEOREF-PLACE-SEARCH',
            '@S-A16-BAD-GEOREF-PLACE-SEARCH-NONE',
            '@S-A16-HAPPY-GEOREF-PLACE-LANDMARK',
            '@S-A16-BAD-GEOREF-PLACE-LANDMARK-NO-ADDRESS',
        ],
    },
    async ({ page, lang, adminWorld, mockApiRequest, upstream }) => {
        const imagery = await readyImagery(
            { emulators: adminWorld.emulators, api: mockApiRequest, upstream },
            adminWorld.accounts.owner.uid,
        );
        await imagery.script({ attempts: [{ outcome: 'no-match' }] });
        const asked: URL[] = [];
        let answer: 'found' | 'landmark' | 'none' | 'down' = 'found';
        // Mapbox's geocoder is an external boundary: mocked, never reached.
        await page.route(GEOCODER, (route) => {
            asked.push(new URL(route.request().url()));
            if (answer === 'down') {
                // An answer that is not the geocoder's (a captive portal, a proxy page): the search failed.
                return route.fulfill({ status: 200, contentType: 'text/html', body: '<p>offline</p>' });
            }
            return route.fulfill({ json: { features: answer === 'none' ? [] : PLACES[answer] } });
        });
        await openGeoreferencer(page, lang);
        await showPane(page, lang, 'map');
        await mapIdle(page);
        const box = page.getByRole('searchbox', { name: georefText(lang, 'adminContent.georef.place.label') });
        const find = page.getByRole('button', { name: georefText(lang, 'adminContent.georef.place.find'), exact: true });

        await box.fill('Piața Unirii');
        await find.click();
        const found = page.getByRole('button', { name: 'Piața Unirii, București' });
        await expect(found).toBeVisible();
        // Within the city's box, in the admin's language, with the admin map's token.
        expect(asked[0]?.searchParams.get('bbox')?.split(',').map(Number)).toHaveLength(4);
        expect(asked[0]?.searchParams.get('language')).toBe(lang);
        await expectStateSound(page, adminVisit('georef.place-found', lang));
        await found.click();
        await mapIdle(page);
        const facts = await mapFacts(page);
        expect(facts.center[0]).toBeCloseTo(26.1027, 3);
        expect(facts.center[1]).toBeCloseTo(44.4268, 3);
        expect(facts.zoom).toBe(16);

        // A landmark is found by its own name, not as the street named after it (the owner, 2026-12-02), and listed by its name
        // alone when the answer has no formatted place.
        expect(asked[0]?.searchParams.get('types')?.split(',')).toContain('poi');
        answer = 'landmark';
        await box.fill('Muzeul Național Cotroceni');
        await find.click();
        const museum = page.getByRole('button', { name: 'Muzeul Național Cotroceni', exact: true });
        await expect(museum).toBeVisible();
        await expectStateSound(page, adminVisit('georef.place-landmark', lang));
        await museum.click();
        await mapIdle(page);
        expect((await mapFacts(page)).center[1]).toBeCloseTo(44.4318, 3);

        // Bad: a name not in the city says what to try; a search that does not answer says to check the connection.
        answer = 'none';
        await box.fill('Atlantis');
        await box.press('Enter');
        await expect(page.getByText(georefText(lang, 'adminContent.georef.place.none', { query: 'Atlantis' }))).toBeVisible();
        await expectStateSound(page, adminVisit('georef.place-none', lang));
        answer = 'down';
        await find.click();
        await expect(page.getByText(georefText(lang, 'adminContent.georef.place.failed'))).toBeVisible();
    },
);
