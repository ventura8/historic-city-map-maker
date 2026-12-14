import { expectStateSound } from '../../../support/state-check.js';
import { adminVisit } from '../../../tour/states.js';
import { ADMIN_LOCK, adminPath, expect, test } from '../../support/test.js';
import { PUBLISH_TIMEOUT_MS } from './layer.js';
import { imageryText, publishedLayer, readyImagery } from './world.js';

test.describe.configure({ lock: ADMIN_LOCK });
test.use({ persona: 'owner', mapOwner: 'owner' });

test(
    'Import Sentinel-2 publishes the selected year once',
    { tag: ['@S-A243-HAPPY', '@S-A243-BAD-DUPLICATE'] },
    async ({ page, lang, adminWorld, mockApiRequest, upstream }) => {
        test.setTimeout(420_000);
        const fixtures = { emulators: adminWorld.emulators, api: mockApiRequest, upstream };
        const imagery = await readyImagery(fixtures, adminWorld.accounts.owner.uid, {}, { published: true });
        const action = imageryText(lang, 'adminContent.layers.sentinelImport');
        async function importYear(): Promise<void> {
            await page.goto(adminPath(lang, 'imagery'));
            await page.reload();
            const years = page.locator('details[data-sentinel-years]');
            await years.locator('summary').click();
            await expectStateSound(page, adminVisit('imagery.sentinel-years', lang));
            const button = years.getByRole('button', { name: `${action} 2015`, exact: true });
            await expect(button).toBeVisible();
            await button.click();
            await expect(page).toHaveURL(/#\/imagery\/version\/sentinel-2-2015$/);
        }
        await importYear();
        const layer = await publishedLayer(imagery, 'sentinel-2-2015', PUBLISH_TIMEOUT_MS);
        expect(layer.id).toBe('sentinel-2-2015-07-12');
        expect(await adminWorld.emulators.document(`cities/${imagery.city}/layers/${layer.id}`)).toMatchObject({
            kind: 'satellite',
            label: { ro: 'Sentinel-2, 2015-07-12', en: 'Sentinel-2, 2015-07-12' },
            rights: { licence: 'CC-BY-4.0', source: { label: 'Copernicus Sentinel-2 (ESA)' } },
            attribution: 'Contains modified Copernicus Sentinel data 2015',
        });
        await importYear();
        expect((await imagery.version('sentinel-2-2015'))?.['state']).toBe('published');
    },
);
