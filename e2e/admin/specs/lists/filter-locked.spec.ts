import { FUNCTIONS_TIMEOUT_MS } from '../../support/emulators.js';
import { expectFilterKeeps, expectListFilter } from '../../support/list-filter.js';
import { ADMIN_LOCK, adminPath, test } from '../../support/test.js';
import { FREE_1968, FRESH_HARVEST, IMAGERY_AT, imageryText, readyImagery, sceneLink, sceneList, TARGET_FRAMES } from '../imagery/world.js';

// One admin test at a time: these lists read the project's singletons (setup/status, admins/*, the server's upstream world).
test.describe.configure({ lock: ADMIN_LOCK });

/**
 * The list filters (behaviour A235; the owner, 2026-11-28) of the pages that read the project's singletons: the Imagery
 * scenes, the scanned archives, Admins and Crash reports. The pages of the admin's own city are filter.spec.ts.
 */
test.use({ persona: 'owner', mapOwner: 'owner' });

test(
    'Imagery: a year keeps the scenes of that year, and no match says so',
    { tag: ['@S-A235-HAPPY-IMAGERY-SCENES', '@S-A235-BAD-IMAGERY-SCENES-NO-MATCH'] },
    async ({ page, lang, adminWorld, mockApiRequest, upstream }) => {
        const fixtures = { emulators: adminWorld.emulators, api: mockApiRequest, upstream };
        const imagery = await readyImagery(fixtures, adminWorld.accounts.owner.uid);
        // A recent harvest: the page does not search again on its own.
        const scenes = [...TARGET_FRAMES, FREE_1968];
        for (const entityId of scenes) {
            await imagery.seedScene(entityId, FRESH_HARVEST);
        }
        await page.goto(adminPath(lang, 'imagery'));
        const rows = sceneList(page, lang).locator('li[data-scene]');

        await expectListFilter({ page, lang, rows, all: scenes.length }, '1966', sceneLink(page, lang, 'DS1035-1057DA023'));
    },
);

test(
    "Archive: an archive's name keeps it, and no match says so",
    { tag: ['@S-A235-HAPPY-ARCHIVE', '@S-A235-BAD-ARCHIVE-NO-MATCH'] },
    async ({ page, lang, adminWorld, mockApiRequest, upstream }) => {
        const owner = adminWorld.accounts.owner.uid;
        const imagery = await readyImagery({ emulators: adminWorld.emulators, api: mockApiRequest, upstream }, owner);
        for (const [id, name] of [
            ['ar-0123456789abcdef', 'harti.zip'],
            ['ar-fedcba9876543210', 'planuri-1911.zip'],
        ] as const) {
            await adminWorld.emulators.setDocument(`cities/${imagery.city}/archives/${id}`, {
                ...{ name, source: 'zip', fileCount: 12, bytes: 2_000_000, scannedAt: IMAGERY_AT, workerId: 'w-0123456789abcdef' },
                ...{ series: [], skipped: {}, createdBy: owner, updatedBy: owner, updatedAt: IMAGERY_AT },
            });
        }
        await page.goto(adminPath(lang, 'imagery'));
        await page.getByRole('radio', { name: imageryText(lang, 'adminContent.imagery.tab.upload') }).click();
        const rows = page.locator('hcm-archive-panel ul.rows > li').filter({ hasText: '.zip' });

        await expectListFilter({ page, lang, rows, all: 2 }, 'planuri', rows.filter({ hasText: 'planuri-1911.zip' }));
    },
);

test.describe('with a second admin', () => {
    test.use({ admins: ['admin'] });

    test(
        'Admins: a name keeps the matching admin, and no match says so',
        { tag: ['@S-A235-HAPPY-ADMINS', '@S-A235-BAD-ADMINS-NO-MATCH'] },
        async ({ page, lang, adminWorld }) => {
            const { emulators, accounts } = adminWorld;
            await emulators.updateFields(`admins/${accounts.admin.uid}`, { email: 'ana.pop@e2e.test' }, ['email']);
            await page.goto(adminPath(lang, 'admins'));
            const rows = page.locator('hcm-admins-page ul.rows > li');
            const list = { page, lang, rows, all: 2, timeout: FUNCTIONS_TIMEOUT_MS };

            await expectListFilter(list, 'ana', rows.filter({ hasText: 'ana.pop@e2e.test' }));
        },
    );
});

test(
    'Crash reports: an error keeps the matching group, and no match says so',
    { tag: ['@S-A235-HAPPY-CRASHES', '@S-A235-BAD-CRASHES-NO-MATCH'] },
    async ({ page, lang, upstream }) => {
        await upstream.scenario('error-reporting.twoGroups', 'server');
        await page.goto(adminPath(lang, 'crashes'));
        const rows = page.locator('hcm-crashes-list-page ul.rows > li');
        const list = { page, lang, rows, all: 2, timeout: FUNCTIONS_TIMEOUT_MS };

        await expectListFilter(list, 'typeerror', rows.filter({ hasText: 'TypeError: Cannot read properties of undefined' }));
        // A service keeps its group too. The test ends on it: the other error's own text says "undefined", which the placeholder
        // guard reads as a leak.
        await expectFilterKeeps(list, 'admin', rows.filter({ hasText: 'e2e admin failure' }));
    },
);
