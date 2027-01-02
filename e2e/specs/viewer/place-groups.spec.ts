import type { Locator, Page } from '@playwright/test';
import type { Locale } from '@hcm/shared';

import { siteManifestData, type Json } from '../../fixtures/manifest.js';
import { renderedFeatureIds, screenPointOf, type LngLat } from '../../support/map.js';
import { expect, test } from '../../support/test.js';
import { closeModalSheet, engineEvents, openLayers, openViewer, serveManifest, t, viewer, visibilitySwitch } from '../../support/viewer.js';

/**
 * A place category's sub-groups in the Layers panel (behaviour V03, the owner, 2026-11-22) and the Place media category
 * (V83, docs/research/M17-stories.md §15): one switch per kind under a chevron, and what each leaves on the map.
 */

const VIEW = '15/44.42780/26.08780';
const BUILDINGS = { ro: 'Clădiri dispărute', en: 'Vanished buildings' } as const;
const STREETS = { ro: 'Străzi dispărute', en: 'Vanished streets' } as const;
const PLACE = 'fixture-cladire';
/** The place's map lies in an empty corner of the city: a click on its footprint can only meet the footprint. */
const PLAN_AT: LngLat = [25.97, 44.37];
const PLAN_VIEW = '15/44.37000/25.97000';

function chevron(page: Page, lang: Locale, name: string): Locator {
    return viewer(page).getByRole('button', { name: t(lang, 'layers.sub.expand', { name }), exact: true });
}

/**
 * How strongly the category's switch is drawn: 1, or 0.6 when it is dimmed. In the middle of the panel: a row under the
 * sticky section header fades out (`overlay-list.ts`), which is not the dimming.
 */
async function switchStrength(page: Page, lang: Locale, name: string): Promise<number> {
    return visibilitySwitch(page, lang, name).evaluate((element) => {
        const host = (element.getRootNode() as ShadowRoot).host;
        host.scrollIntoView({ block: 'center' });
        return Number(getComputedStyle(host).opacity);
    });
}

test(
    'The chevron of a category with points and areas opens one switch for each, and a switch hides its places',
    { tag: '@S-V03-HAPPY-PLACE-SUBGROUPS' },
    async ({ page, lang }) => {
        const manifest = siteManifestData();
        const places = manifest['pois'] as Json[];
        const street = places.find((poi) => poi['id'] === 'fixture-strada');
        // An import names its own group: this street is one of the "Poduri", the fixture's own stays a line.
        manifest['pois'] = [...places, { ...street, id: 'fixture-pod', title: { ro: 'Pod (fixture)' }, group: 'Poduri' }];
        await serveManifest(page, manifest);
        await openViewer(page, { lang, hash: VIEW });
        await openLayers(page, lang);
        const shown = (): Promise<string[]> => renderedFeatureIds(page, 'hcm-poi-cladiri-');
        await expect.poll(shown).toEqual([PLACE, 'fixture-cvartal']);

        const toggle = chevron(page, lang, BUILDINGS[lang]);
        const areas = visibilitySwitch(page, lang, t(lang, 'layers.sub.areas'));
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await expect(areas).toBeHidden();
        await toggle.click();
        await expect(toggle).toHaveAttribute('aria-expanded', 'true');
        await expect(visibilitySwitch(page, lang, t(lang, 'layers.sub.points'))).toBeVisible();
        await expect(areas).toBeChecked();

        await areas.click();
        await expect(areas).not.toBeChecked();
        await expect.poll(shown).toEqual([PLACE]);
        await expect(visibilitySwitch(page, lang, BUILDINGS[lang])).toBeChecked();
        await expect.poll(() => switchStrength(page, lang, BUILDINGS[lang])).toBe(0.6);

        await areas.click();
        await expect.poll(shown).toEqual([PLACE, 'fixture-cvartal']);
        await expect.poll(() => switchStrength(page, lang, BUILDINGS[lang])).toBe(1);

        await chevron(page, lang, STREETS[lang]).click();
        await expect(visibilitySwitch(page, lang, t(lang, 'layers.sub.lines'))).toBeVisible();
        await visibilitySwitch(page, lang, 'Poduri').click();
        await expect.poll(() => renderedFeatureIds(page, 'hcm-poi-strazi-')).toEqual(['fixture-strada']);
    },
);

test(
    'A category whose places are all of one kind has no chevron, and its switch is never dimmed',
    { tag: '@S-V03-BAD-ONE-GROUP-NO-CHEVRON' },
    async ({ page, lang }) => {
        await openViewer(page, { lang, hash: VIEW });
        await openLayers(page, lang);
        // The buildings have two kinds: the panel does draw chevrons.
        await expect(chevron(page, lang, BUILDINGS[lang])).toBeVisible();
        const streets = visibilitySwitch(page, lang, STREETS[lang]);
        await expect(streets).toBeChecked();
        await expect(chevron(page, lang, STREETS[lang])).toHaveCount(0);
        await expect.poll(() => switchStrength(page, lang, STREETS[lang])).toBe(1);

        await streets.click();
        await expect(streets).not.toBeChecked();
        await expect.poll(() => renderedFeatureIds(page, 'hcm-poi-strazi-')).toEqual([]);
        await expect.poll(() => switchStrength(page, lang, STREETS[lang])).toBe(1);
    },
);

/** The fixture city whose demolished building has a map, a photo from the street and one from inside. */
function placeMediaManifest(): Json {
    const manifest = siteManifestData();
    const [lng, lat] = PLAN_AT;
    const layers = manifest['layers'] as [Json, ...Json[]];
    const plan = {
        ...layers[0],
        id: 'place-map',
        kind: 'map',
        label: { ro: 'Planul locului', en: 'Map of the place' },
        bounds: [
            [lng - 0.004, lat - 0.003],
            [lng + 0.004, lat + 0.003],
        ],
        placeIds: [PLACE],
    };
    manifest['layers'] = [...layers, plan];
    const photos = manifest['photos'] as Json[];
    manifest['photos'] = photos.map((photo) => (photo['id'] === 'mihai-voda-1978' ? { ...photo, kind: 'interior' } : photo));
    return manifest;
}

test(
    'Place media is off at first, has one switch per kind, and the footprint of a map opens its place',
    { tag: '@S-V83-HAPPY-PLACE-MEDIA-LAYER' },
    async ({ page, lang }) => {
        await serveManifest(page, placeMediaManifest());
        await openViewer(page, { lang, hash: PLAN_VIEW });
        await openLayers(page, lang);
        const name = t(lang, 'layers.placeMedia');
        const category = visibilitySwitch(page, lang, name);
        const shown = (): Promise<string[]> => renderedFeatureIds(page, 'hcm-poi-place-media-');
        await expect(category).not.toBeChecked();
        expect(await shown()).toEqual([]);

        await category.click();
        await expect(category).toBeChecked();
        await expect.poll(shown).toEqual([PLACE]);
        await chevron(page, lang, name).click();
        for (const kind of ['maps', 'ground', 'interior'] as const) {
            await expect(visibilitySwitch(page, lang, t(lang, `poi.media.${kind}`))).toBeChecked();
        }
        await expect(visibilitySwitch(page, lang, t(lang, 'poi.media.aerial'))).toHaveCount(0);

        // Only the map's footprint is in view: its kind's switch takes it off the map and puts it back.
        const maps = visibilitySwitch(page, lang, t(lang, 'poi.media.maps'));
        await maps.click();
        await expect.poll(shown).toEqual([]);
        await maps.click();
        await expect.poll(shown).toEqual([PLACE]);

        await closeModalSheet(page);
        const point = await screenPointOf(page, PLAN_AT);
        await page.mouse.click(point.x, point.y);
        await expect(viewer(page).locator('hcm-poi-detail')).toBeVisible();
        expect(await engineEvents(page, 'hcm-poi-open')).toEqual([{ poiId: PLACE }]);
    },
);

test('A city whose places have no media shows no Place media category', { tag: '@S-V83-BAD-NO-PLACE-MEDIA' }, async ({ page, lang }) => {
    const manifest = siteManifestData();
    manifest['pois'] = (manifest['pois'] as Json[]).map((poi) => ({ ...poi, photoIds: [] }));
    await serveManifest(page, manifest);
    await openViewer(page, { lang, hash: VIEW });
    await openLayers(page, lang);

    await expect(visibilitySwitch(page, lang, BUILDINGS[lang])).toBeVisible();
    const name = t(lang, 'layers.placeMedia');
    await expect(visibilitySwitch(page, lang, name)).toHaveCount(0);
    await expect(chevron(page, lang, name)).toHaveCount(0);
    await expect(viewer(page).locator('hcm-layer-panel').getByText(name, { exact: true })).toHaveCount(0);
});
