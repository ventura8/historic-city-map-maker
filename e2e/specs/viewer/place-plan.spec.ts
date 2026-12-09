import type { Locator, Page } from '@playwright/test';

import { mapFacts } from '../../support/map.js';
import { expect, test } from '../../support/test.js';
import { callController, hashParam, openLayers, openViewer, serveManifest, viewer } from '../../support/viewer.js';
import { PLACE, PLAN, planManifest } from '../../tour/place-plan-states.js';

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

test('A plan linked to a different place stays hidden', { tag: '@S-V80-BAD-PLAN' }, async ({ page }) => {
    await serveManifest(page, planManifest());
    await openViewer(page, { lang: 'en', hash: `place=fixture-strada&plan=${PLAN}&layers=${PLAN}` });
    await expect(viewer(page).locator('hcm-poi-detail')).toHaveCount(0);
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
