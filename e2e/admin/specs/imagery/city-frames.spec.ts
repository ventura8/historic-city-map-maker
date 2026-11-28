import { ADMIN_LOCK, adminPath, expect, test } from '../../support/test.js';
import { errorText, FREE_1968, FRESH_HARVEST, imageryText, readyImagery, sceneLink } from './world.js';

test.describe.configure({ lock: ADMIN_LOCK });
test.use({ persona: 'owner', mapOwner: 'owner' });

function strip(east: number) {
    const corners = {
        nw: { lng: 25.9, lat: 44.6 },
        ne: { lng: east, lat: 44.6 },
        se: { lng: east, lat: 44.3 },
        sw: { lng: 25.9, lat: 44.3 },
    };
    return { corners, footprint: Object.values(corners), coverage: 1 };
}

test(
    'Find separates frames that miss the city from frames at the coverage limit',
    { tag: ['@S-A11-HAPPY-CITY-FRAME', '@S-A11-BAD-CITY-FRAME'] },
    async ({ page, lang, adminWorld, mockApiRequest, upstream }) => {
        const imagery = await readyImagery(
            { emulators: adminWorld.emulators, api: mockApiRequest, upstream },
            adminWorld.accounts.owner.uid,
        );
        await imagery.seedScene(FREE_1968, FRESH_HARVEST, strip(25.98));
        const outside = 'DS1035-1057DA023';
        await imagery.seedScene(outside, FRESH_HARVEST, strip(25.9796));
        await page.goto(adminPath(lang, 'imagery'));
        await expect(sceneLink(page, lang, FREE_1968)).toBeVisible();
        await expect(sceneLink(page, lang, outside)).toHaveCount(0);
        await page.getByText(imageryText(lang, 'adminContent.imagery.excluded'), { exact: true }).click();
        await expect(page.locator('details li').filter({ hasText: outside })).toContainText(
            errorText(lang, 'apiError.imagery.frameCoverage'),
        );
    },
);
