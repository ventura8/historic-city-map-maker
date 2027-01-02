import { expectStateSound } from '../../../support/state-check.js';
import { adminVisit } from '../../../tour/states.js';
import { expect, test } from '../../support/content-test.js';
import type { ContentWorld } from '../../support/content.js';
import { expectFilterCleared, expectFilterKeeps, expectFilterNone, expectListFilter, filterBox } from '../../support/list-filter.js';
import { contentText, expectEntries, seedCity, seedJob, seedPlace } from '../../support/ops.js';
import { seedLayer } from '../settings/world.js';

/**
 * The list filters (behaviour A235; the owner, 2026-11-28) of the pages that read the admin's own city, each in a city of
 * the test's own (no lock): Layers, Inbox, Jobs, Stories and History. The lists that read the project's singletons
 * (Imagery, Archive, Admins, Crash reports) are filter-locked.spec.ts.
 */

const AT = new Date('2026-10-17T09:00:00.000Z');
const LAYERS = 210;
const LAYER_1982 = 'kh-9-hexagon-29-iunie-1982';

/** `LAYERS` layers, one of them of 1982; the others are of 1900 to 1979 and hold no "1982" anywhere. */
async function seedLayers(content: ContentWorld): Promise<void> {
    await seedLayer(content, LAYER_1982, AT, { year: 1982, label: { ro: 'KH-9 Hexagon, 29 iunie 1982' } });
    const others = Array.from({ length: LAYERS - 1 }, (_, index) => index);
    for (let start = 0; start < others.length; start += 25) {
        await Promise.all(
            others.slice(start, start + 25).map((index) => {
                const name = `plan-${String(index).padStart(3, '0')}`;
                return seedLayer(content, name, AT, { year: 1900 + (index % 80), label: { ro: `Planul ${name}` }, order: index + 2 });
            }),
        );
    }
}

test(
    'Layers: a year keeps the layers of that year, every layer is drawn past 200, and no match says so',
    { tag: ['@S-A235-HAPPY-LAYERS-YEAR', '@S-A235-BAD-NO-MATCH'] },
    async ({ page, lang, content }) => {
        test.setTimeout(180_000);
        await seedCity(content, AT);
        await seedLayers(content);
        await page.goto(content.address(lang, 'layers', { map: false }));
        const rows = page.locator('hcm-layers-page').getByRole('listitem');
        const list = { page, lang, rows, all: LAYERS };

        await expect(rows).toHaveCount(LAYERS);
        await expect(page.getByRole('button', { name: contentText(lang, 'adminContent.common.more') })).toHaveCount(0);
        const kept = page.locator(`hcm-layers-page a[href*="layers/${LAYER_1982}"]`);
        await expectFilterKeeps(list, '1982', kept);
        // The address keeps the query: the page opened again from it shows the same list.
        await page.reload();
        await expect(filterBox(page, lang)).toHaveValue('1982');
        await expect(rows).toHaveCount(1);
        await expect(kept).toBeVisible();

        await expectFilterNone(list);
        await expectStateSound(page, adminVisit('layers.filter-none', lang));
        await expectFilterCleared(list);
        await expectFilterNone(list);
        await filterBox(page, lang).press('Escape');
        await expect(filterBox(page, lang)).toHaveValue('');
        await expect(rows).toHaveCount(LAYERS);
    },
);

test(
    'Inbox: a word keeps the matching notification, and no match says so',
    { tag: ['@S-A235-HAPPY-INBOX', '@S-A235-BAD-INBOX-NO-MATCH'] },
    async ({ page, lang, content }) => {
        await seedCity(content, AT);
        for (const [id, label] of [
            ['n-corona', 'Corona 1966'],
            ['n-plan', 'Planul 1911'],
        ] as const) {
            await content.emulators.setDocument(`admins/${content.uid}/inbox/${id}`, {
                kind: 'job.failed',
                severity: 'error',
                cityId: content.city,
                params: { label },
                link: '#/jobs',
                createdAt: AT,
                read: false,
                updatedBy: 'system:notify',
                updatedAt: AT,
            });
        }
        await page.goto(content.address(lang, 'inbox', { map: false }));
        const rows = page.locator('hcm-inbox-page a.row');

        await expectListFilter({ page, lang, rows, all: 2 }, 'corona', rows.and(page.locator('[data-item="n-corona"]')));
    },
);

test(
    'Jobs: a word keeps the matching job, and no match says so',
    { tag: ['@S-A235-HAPPY-JOBS', '@S-A235-BAD-JOBS-NO-MATCH'] },
    async ({ page, lang, content }) => {
        await seedCity(content, AT);
        const job = { type: 'usgs-import', params: { entityId: 'DS1035-1057DA023', dataset: 'corona2' }, createdBy: content.uid };
        await seedJob(content, 'finished', { ...job, status: 'succeeded' }, AT);
        await seedJob(content, 'stopped', { ...job, status: 'cancelled' }, AT);
        await page.goto(content.address(lang, 'jobs', { map: false }));
        const rows = page.locator('hcm-jobs-page ul.rows > li');

        await expectListFilter({ page, lang, rows, all: 2 }, 'succeeded', rows.locator('a[href*="jobs/finished"]'));
    },
);

test(
    'Stories: a title word keeps the matching story, and no match says so',
    { tag: ['@S-A235-HAPPY-STORIES', '@S-A235-BAD-STORIES-NO-MATCH'] },
    async ({ page, lang, content }) => {
        await seedCity(content, AT);
        for (const [id, title] of [
            ['s-1', 'Hanul lui Manuc'],
            ['s-2', 'Teatrul Național'],
        ] as const) {
            await content.setDocument(`stories/${id}`, {
                title: { ro: title },
                body: { ro: 'O clădire din centru.' },
                published: true,
                updatedBy: 'system:photos',
                updatedAt: AT,
            });
        }
        await page.goto(content.address(lang, 'stories', { map: false }));
        const rows = page.locator('hcm-stories-page ul.rows > li');

        await expectListFilter({ page, lang, rows, all: 2 }, 'hanul', rows.filter({ hasText: 'Hanul lui Manuc' }));
    },
);

test(
    "History: a place's word keeps its change, and no match says so",
    { tag: ['@S-A235-HAPPY-HISTORY', '@S-A235-BAD-HISTORY-NO-MATCH'] },
    async ({ page, lang, content }) => {
        await seedCity(content, AT);
        await seedPlace(content, 'p-1', 'Central Station', AT);
        await seedPlace(content, 'p-2', 'Old Market', AT);
        await expectEntries(content, 'p-1', 1);
        await expectEntries(content, 'p-2', 1);
        await page.goto(content.address(lang, 'history', { map: false }));
        const rows = page.locator('hcm-history-page ul.rows > li');

        // The two places and the city itself, whose creation is a change too.
        await expectListFilter({ page, lang, rows, all: 3 }, 'station', rows.filter({ hasText: 'Central Station' }));
    },
);
