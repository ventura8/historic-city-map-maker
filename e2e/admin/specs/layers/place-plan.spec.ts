import { expect, test } from '../../support/content-test.js';
import { seedPublicCity } from '../../support/flows.js';
import { seedPlace } from '../pois/places.js';
import { seedLayer, text } from '../settings/world.js';

test(
    'The layer editor saves the place selected for a plan',
    { tag: ['@S-A199-HAPPY-PLAN', '@S-A199-BAD-PLAN-DISCARD'] },
    async ({ page, lang, content }) => {
        const at = new Date('2026-12-09T10:00:00Z');
        await seedPublicCity(content, at);
        await seedPlace(content, { id: 'park', title: 'Parc', at: [26.1, 44.43] }, at);
        await seedLayer(content, 'plan', at, { published: false, attribution: 'City archive' });
        await page.goto(content.address(lang, 'layers/plan'));
        await expect(page.getByRole('heading', { name: text(lang, 'adminContent.pois.places.layerLabel') })).toBeVisible();
        await expect(page.locator('#layer-places option[value=park]')).toHaveCount(1);
        await page.locator('#layer-places').selectOption('park');
        const save = page.getByRole('button', { name: text(lang, 'adminContent.common.save'), exact: true });
        await expect(save).toBeEnabled();
        await save.click();
        const owners = async () => (await content.document('layers/plan'))?.['placeIds'];
        await expect.poll(owners).toEqual(['park']);
        await expect(save).toBeDisabled();
        const remove = page.getByRole('button', { name: text(lang, 'adminContent.pois.places.remove', { title: 'Parc' }) });
        await remove.click();
        await expect(remove).toHaveCount(0);
        await page.getByRole('button', { name: text(lang, 'adminContent.common.discard'), exact: true }).click();
        await expect(remove).toBeVisible();
        await expect.poll(owners).toEqual(['park']);
    },
);
