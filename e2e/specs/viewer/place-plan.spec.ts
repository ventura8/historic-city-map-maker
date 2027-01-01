import type { Locator, Page } from '@playwright/test';

import { mapFacts, mapIdle } from '../../support/map.js';
import { expect, test } from '../../support/test.js';
import { callController, hashParam, openLayers, openViewer, serveManifest, viewer, waitForEngineEvent } from '../../support/viewer.js';
import { GROUND_FLOOR, PLACE, PLAN, UPPER_FLOOR, floorManifest, planManifest } from '../../tour/place-plan-states.js';

test('A place plan opens over the map, shares its opacity and closes with the place', { tag: '@S-V80-HAPPY-PLAN' }, async ({ page }) => {
    await serveManifest(page, planManifest());
    await openViewer(page, { lang: 'en' });
    await callController(page, 'openPoi', PLACE);
    const card = viewer(page).locator('hcm-poi-detail');
    await card.getByRole('button', { name: 'Show the plan on the map: Exhibition' }).click();
    await expect.poll(async () => (await mapFacts(page)).visibleLayers).toContain(`hcm-raster-${PLAN}`);
    await card.getByRole('slider').press('Home');
    await card.getByRole('slider').press('ArrowRight');
    await expect.poll(() => hashParam(page, 'plan')).toBe(PLAN);
    await expect.poll(() => hashParam(page, 'op')).toContain(PLAN);
    await page.reload();
    await expect(card.getByRole('slider')).toHaveAttribute('aria-valuenow', '1');
    await callController(page, 'openPoi', null);
    await expect(card).toHaveCount(0);
    await expect.poll(async () => (await mapFacts(page)).visibleLayers).not.toContain(`hcm-raster-${PLAN}`);
    await expect.poll(() => hashParam(page, 'plan')).toBeNull();
});

test("A plan linked to a different place stays hidden and the link's place still opens", { tag: '@S-V80-BAD-PLAN' }, async ({ page }) => {
    await serveManifest(page, planManifest());
    await openViewer(page, { lang: 'en', hash: `place=fixture-strada&plan=${PLAN}&layers=${PLAN}` });
    const card = viewer(page).locator('hcm-poi-detail');
    await expect(card).toHaveCount(1);
    await expect(card.getByRole('slider')).toHaveCount(0);
    await expect.poll(async () => (await mapFacts(page)).visibleLayers).not.toContain(`hcm-raster-${PLAN}`);
    await callController(page, 'openPoi', null);
    await openLayers(page, 'en');
    await expect(viewer(page).locator('hcm-layer-panel').getByText('Exhibition', { exact: true })).toHaveCount(0);
});

/** Opens the place's card and shows its plan from the card's Maps. */
async function showPlan(page: Page): Promise<Locator> {
    await callController(page, 'openPoi', PLACE);
    const card = viewer(page).locator('hcm-poi-detail');
    await card.getByRole('button', { name: 'Show the plan on the map: Exhibition' }).click();
    await expect(card.getByRole('slider')).toBeVisible();
    return card;
}

test(
    'A plan dragged to 0 and closed reopens at its default opacity, a dimmed one keeps its own',
    { tag: ['@S-V80-HAPPY-PLAN-REOPEN-OPAQUE', '@S-V80-BAD-PLAN-REOPEN-DIMMED'] },
    async ({ page }) => {
        await serveManifest(page, planManifest());
        await openViewer(page, { lang: 'en' });
        const card = await showPlan(page);
        const initial = await card.getByRole('slider').getAttribute('aria-valuenow');
        await card.getByRole('slider').press('Home');
        await expect(card.getByRole('slider')).toHaveAttribute('aria-valuenow', '0');
        await callController(page, 'openPoi', null);

        const reopened = await showPlan(page);
        await expect(reopened.getByRole('slider')).toHaveAttribute('aria-valuenow', initial ?? '');
        await expect.poll(async () => (await mapFacts(page)).visibleLayers).toContain(`hcm-raster-${PLAN}`);

        await reopened.getByRole('slider').press('Home');
        await reopened.getByRole('slider').press('ArrowRight');
        await callController(page, 'openPoi', null);
        const dimmed = await showPlan(page);
        await expect(dimmed.getByRole('slider')).toHaveAttribute('aria-valuenow', '1');
    },
);

test(
    "The plan's button is pressed while the plan is shown and hides it, keeping the place open",
    { tag: ['@S-V80-HAPPY-PLAN-TOGGLE', '@S-V80-BAD-PLAN-HIDDEN-NOT-RESTORED'] },
    async ({ page }) => {
        await serveManifest(page, planManifest());
        await openViewer(page, { lang: 'en' });
        const card = await showPlan(page);
        const hide = card.getByRole('button', { name: 'Hide the plan from the map: Exhibition' });
        await expect(hide).toHaveAttribute('aria-pressed', 'true');

        await hide.click();

        const show = card.getByRole('button', { name: 'Show the plan on the map: Exhibition' });
        await expect(show).toHaveAttribute('aria-pressed', 'false');
        await expect(card.getByRole('slider')).toHaveCount(0);
        await expect.poll(async () => (await mapFacts(page)).visibleLayers).not.toContain(`hcm-raster-${PLAN}`);
        await expect.poll(() => hashParam(page, 'plan')).toBeNull();
        await page.reload();
        await waitForEngineEvent(page, 'hcm-ready');
        await mapIdle(page);
        expect((await mapFacts(page)).visibleLayers).not.toContain(`hcm-raster-${PLAN}`);
        await expect(viewer(page).locator('hcm-poi-detail')).toHaveCount(0);
    },
);

test(
    'Choosing a floor shows its plan, there and back, with the map where it was; after hiding it, a floor shows again',
    { tag: ['@S-V82-HAPPY-FLOOR-SWITCH', '@S-V82-BAD-FLOOR-HIDDEN'] },
    async ({ page }) => {
        await serveManifest(page, floorManifest());
        await openViewer(page, { lang: 'en', hash: `16/44.4247/26.0846&place=${PLACE}&plan=${GROUND_FLOOR}` });
        const card = viewer(page).locator('hcm-poi-detail');
        const visible = async (): Promise<readonly string[]> =>
            (await mapFacts(page)).visibleLayers.filter((id) => id.endsWith(GROUND_FLOOR) || id.endsWith(UPPER_FLOOR));
        await expect.poll(visible).toEqual([`hcm-raster-${GROUND_FLOOR}`]);
        const view = async (): Promise<unknown> => {
            await mapIdle(page);
            const { center, zoom } = await mapFacts(page);
            return { center, zoom };
        };
        const before = await view();

        await card.getByRole('radio', { name: 'First floor' }).click();
        await expect.poll(visible).toEqual([`hcm-raster-${UPPER_FLOOR}`]);
        await expect(card.getByRole('slider')).toBeVisible();
        await expect.poll(() => hashParam(page, 'plan')).toBe(UPPER_FLOOR);
        await card.getByRole('radio', { name: 'Ground floor' }).click();
        await expect.poll(visible).toEqual([`hcm-raster-${GROUND_FLOOR}`]);
        await expect(card.getByRole('radio', { name: 'Ground floor' })).toHaveAttribute('aria-checked', 'true');
        expect(await view()).toEqual(before);

        await card.getByRole('button', { name: 'Hide the plan from the map: Ground floor plan' }).click();
        await expect.poll(visible).toEqual([]);
        await card.getByRole('radio', { name: 'Ground floor' }).click();
        await expect.poll(visible).toEqual([`hcm-raster-${GROUND_FLOOR}`]);
        await expect.poll(view).not.toEqual(before);
    },
);
