import { JOB_STEPS, translateAdminContent, translateApiError, type AdminContentKey } from '@hcm/shared';
import type { Page } from '@playwright/test';

import { expectStateSound } from '../../../support/state-check.js';
import { adminVisit } from '../../../tour/states.js';
import { expect, test } from '../../support/content-test.js';
import type { ContentWorld } from '../../support/content.js';
import { seedCity, seedJob } from '../../support/ops.js';

/**
 * A raster job on the Jobs page (behaviour A18, docs/research/M3-interfaces.md §10.6), in a city of the admin's own (the
 * content world: Jobs reads the city only, so no lock): the pipeline's and the publisher's steps by their names in the
 * page's language, why a job waits in words (USGS, the admin's points, the approval, the month's compute units), the
 * georeferencer for a job waiting for points, and Run it again on a failed one. The jobs are written as the dispatcher,
 * the pipeline and the publisher leave them, every wait ending far in the future: a locked spec's `imagery.tick` serves
 * every city, and a USGS wait it found over would start a run here and take one of the server's two running slots.
 */

const AT = new Date('2026-10-20T09:00:00Z');
/** When the waits end: never during a run (`imagery.tick` resumes a USGS wait that is over, in any city). */
const RETRY_AT = new Date('2100-01-01T00:00:00Z');

/** A text of the admin's catalogues. */
function text(lang: 'ro' | 'en', key: string, params: Readonly<Record<string, string>> = {}): string {
    return translateAdminContent(lang, key as AdminContentKey, params);
}

const IMPORT = {
    type: 'usgs-import',
    params: { entityId: 'DS1035-1057DA023', dataset: 'corona2', sensor: 'KH-4A' },
    layerId: 'kh-4a-1966',
};

/** The waits a raster job can be in, with the status each comes with. */
const WAITS = [
    { id: 'usgs', status: 'waiting_usgs', waitReason: 'usgs-maintenance', key: 'adminContent.imagery.wait.usgsMaintenance' },
    { id: 'points', status: 'awaiting_gcps', waitReason: 'gcps', key: 'adminContent.imagery.wait.gcps' },
    { id: 'approval', status: 'awaiting_approval', waitReason: 'approval', key: 'adminContent.imagery.wait.approval' },
    { id: 'units', status: 'awaiting_approval', waitReason: 'compute-units', key: 'adminContent.imagery.wait.computeUnits' },
] as const;

/** The steps of an import that failed unpacking, as the pipeline leaves them (the job lists every step from its start). */
const STEPS_OF_FAILED = Object.fromEntries(
    JOB_STEPS['usgs-import'].map((step, index) => [step, { status: ['done', 'failed'][index] ?? 'pending' }]),
);

test(
    "A raster job reads in the admin's words",
    { tag: ['@S-A18-HAPPY-RASTER-STEPS', '@S-A18-HAPPY-STEP-ORDER'] },
    async ({ page, lang, content }) => {
        await seedCity(content, AT);
        for (const wait of WAITS) {
            await seedJob(
                content,
                wait.id,
                {
                    ...IMPORT,
                    status: wait.status,
                    waitReason: wait.waitReason,
                    versionId: wait.id,
                    retryAt: RETRY_AT,
                    createdBy: content.uid,
                    attempt: 1,
                },
                AT,
            );
        }
        await seedJob(
            content,
            'failed',
            {
                ...IMPORT,
                status: 'failed',
                versionId: 'failed',
                attempt: 1,
                createdBy: content.uid,
                steps: STEPS_OF_FAILED,
                error: { code: 'apiError.imagery.archiveCorrupt', message: 'the archive could not be read' },
            },
            AT,
        );

        // Every step of an import, the pipeline's and the publisher's, by its name.
        await page.goto(content.address(lang, 'jobs/failed', { map: false }));
        // Finding 80 of 2026-11-03: in the order the type runs them, not the stored map's.
        await expect(page.getByRole('term')).toHaveText(
            JOB_STEPS['usgs-import'].map((step) => text(lang, `adminContent.jobs.stepName.${step}`)),
        );
        for (const step of JOB_STEPS['usgs-import']) {
            await expect(page.getByText(text(lang, `adminContent.jobs.stepName.${step}`), { exact: true })).toBeVisible();
        }
        await expect(page.getByRole('button', { name: text(lang, 'adminContent.jobs.retry'), exact: true })).toBeEnabled();
        await expectStateSound(page, adminVisit('imagery.job-failed', lang));

        // Why each waiting job waits, in words; the one waiting for points opens the georeferencer.
        for (const wait of WAITS) {
            await page.goto(content.address(lang, `jobs/${wait.id}`, { map: false }));
            await expect(page.locator(`[data-wait="${wait.waitReason}"]`)).toContainText(text(lang, wait.key));
        }
        await page.goto(content.address(lang, 'jobs/points', { map: false }));
        await expect(page.getByRole('link', { name: text(lang, 'adminContent.jobs.openGeoref') })).toHaveAttribute(
            'href',
            '#/georef/points',
        );
        await expectStateSound(page, adminVisit('imagery.job-points', lang));
        await expect(page.getByRole('button', { name: text(lang, 'adminContent.jobs.retry'), exact: true })).toHaveCount(0);
    },
);

test(
    'The Jobs page: the computer in a card above, the list and an open job side by side from 1200 px, stacked below',
    { tag: ['@S-A62-HAPPY-JOBS-LAYOUT', '@S-A62-BAD-JOBS-LAYOUT'] },
    async ({ page, lang, content }) => {
        await seedCity(content, AT);
        await seedJob(
            content,
            'failed',
            { ...IMPORT, status: 'failed', versionId: 'failed', attempt: 1, createdBy: content.uid, steps: STEPS_OF_FAILED },
            AT,
        );

        await page.setViewportSize({ width: 1680, height: 900 });
        await page.goto(content.address(lang, 'jobs/failed', { map: false }));
        const split = page.locator('hcm-jobs-page hcm-list-detail');
        await expect(split).toHaveAttribute('split', '');
        const card = page.locator('hcm-jobs-page details[data-computer]');
        await expect(card).toHaveAttribute('open', '');
        const [cardBox, listBox] = [await card.boundingBox(), await split.locator('.pane.list').boundingBox()];
        expect(listBox?.width ?? 0).toBeGreaterThanOrEqual(360);
        expect((cardBox?.y ?? Number.NaN) + (cardBox?.height ?? 0)).toBeLessThanOrEqual(listBox?.y ?? Number.NaN);

        // Below 1200 px the open job replaces the list, with Back to it.
        await page.setViewportSize({ width: 1100, height: 900 });
        await expect(split).not.toHaveAttribute('split', '');
        await expect(split.locator('.pane.list')).toBeHidden();
        await expect(page.getByRole('button', { name: text(lang, 'adminContent.common.back') })).toBeVisible();
    },
);

/** A series of a local archive (M20), as `imagery.archiveImport` queues it for the owner's computer. */
const ARCHIVE_SERIES = {
    type: 'archive-series',
    params: {
        archiveId: 'ar-0123456789abcdef',
        seriesId: 's-0123456789ab',
        class: 'grid',
        sheets: 4,
        encoding: 'lineart',
        order: 0,
        referenceLayerIds: [],
    },
    layerId: 'plan-1911',
    runOn: 'local',
    localOnly: true,
};

/** The failure an older worker image left (2026-11-09): the type it did not run, its attempts used up. */
const OUTDATED_FAILURE = {
    status: 'failed',
    attempt: 3,
    error: { code: 'apiError.invalidRequest', message: 'the pipeline does not run archive-series jobs' },
};

test(
    'A job an outdated computer could not run offers Run it again past its attempts; an ordinary exhausted one does not',
    { tag: ['@S-A12-HAPPY-RETRY-OUTDATED', '@S-A12-BAD-RETRY-EXHAUSTED'] },
    async ({ page, lang, content }) => {
        await seedCity(content, AT);
        await content.emulators.setDocument(`cities/${content.city}/layerVersions/outdated`, {
            ...{ layerId: 'plan-1911', origin: 'archive', state: 'failed', year: 1911, label: { ro: 'Plan 1911' } },
            source: { kind: 'archive', archiveId: 'ar-0123456789abcdef', seriesId: 's-0123456789ab', sheetCount: 4 },
            error: { code: 'apiError.invalidRequest' },
            ...{ jobId: 'outdated', createdBy: 'system:imagery', createdAt: AT, updatedBy: 'system:imagery', updatedAt: AT },
        });
        await seedJob(content, 'outdated', { ...ARCHIVE_SERIES, ...OUTDATED_FAILURE, versionId: 'outdated', createdBy: content.uid }, AT);
        await seedJob(
            content,
            'exhausted',
            {
                ...IMPORT,
                status: 'failed',
                versionId: 'exhausted',
                attempt: 3,
                createdBy: content.uid,
                steps: STEPS_OF_FAILED,
                error: { code: 'apiError.imagery.archiveCorrupt', message: 'the archive could not be read' },
            },
            AT,
        );

        // The archive's job by its own title, its error without a placeholder left in it, and Run it again.
        await page.goto(content.address(lang, 'jobs/outdated', { map: false }));
        await expect(page.getByRole('heading', { name: text(lang, 'adminContent.jobs.type.archiveSeries') })).toBeVisible();
        await expect(page.locator('hcm-jobs-page')).not.toContainText('{count}');
        const retry = page.getByRole('button', { name: text(lang, 'adminContent.jobs.retry'), exact: true });
        await expect(retry).toBeEnabled();
        await retry.click();
        await expect(page.locator('hcm-jobs-page .pane .chips .tag')).toContainText(text(lang, 'adminContent.jobs.status.queued'));
        await expect.poll(async () => (await content.emulators.document(`cities/${content.city}/jobs/outdated`))?.['attempt']).toBe(0);

        // An import that failed on its own three times stays failed, with no Run it again.
        await page.goto(content.address(lang, 'jobs/exhausted', { map: false }));
        await expect(page.getByRole('heading', { name: text(lang, 'adminContent.jobs.type.usgsImport') })).toBeVisible();
        await expect(page.getByRole('button', { name: text(lang, 'adminContent.jobs.retry'), exact: true })).toHaveCount(0);
    },
);

/** A failed import of the scene, and one hour later the same scene's import that worked (the owner, 2026-11-21). */
const LATER = new Date('2026-10-20T10:00:00Z');
const EARLIER = new Date('2026-10-20T08:00:00Z');

test(
    'A failed job a later run that worked replaced says so with no Retry; one nothing replaced keeps its error and Retry',
    { tag: ['@S-A195-HAPPY-REPLACED-JOB', '@S-A195-BAD-NOT-REPLACED'] },
    async ({ page, lang, content }) => {
        await seedCity(content, AT);
        const failure = { status: 'failed', attempt: 1, createdBy: content.uid, steps: STEPS_OF_FAILED };
        const error = { code: 'apiError.imagery.archiveCorrupt', message: 'the archive could not be read' };
        await seedJob(content, 'old', { ...IMPORT, ...failure, versionId: 'old', error }, AT);
        await seedJob(content, 'new', { ...IMPORT, status: 'succeeded', versionId: 'new', createdBy: content.uid }, LATER);
        // Another scene's failure, and a success of that scene from before it: nothing replaced it.
        const other = { ...IMPORT, params: { ...IMPORT.params, entityId: 'DS1035-1057DA024' } };
        await seedJob(content, 'other', { ...other, ...failure, versionId: 'other', error }, AT);
        await seedJob(content, 'before', { ...other, status: 'succeeded', versionId: 'before', createdBy: content.uid }, EARLIER);

        await page.goto(content.address(lang, 'jobs/old', { map: false }));
        const replaced = text(lang, 'adminContent.jobs.replaced');
        await expect(page.locator('hcm-jobs-page [data-replaced]')).toContainText(replaced);
        await expect(page.getByRole('link', { name: text(lang, 'adminContent.jobs.replacedOpen') })).toHaveAttribute('href', /jobs\/new$/);
        await expect(page.locator('hcm-jobs-page a.row[href$="/old"]')).toContainText(replaced);
        await expect(page.getByRole('button', { name: text(lang, 'adminContent.jobs.retry'), exact: true })).toHaveCount(0);
        await expectStateSound(page, adminVisit('imagery.job-failed', lang));

        await page.goto(content.address(lang, 'jobs/other', { map: false }));
        await expect(page.locator('hcm-jobs-page [data-replaced]')).toHaveCount(0);
        await expect(page.locator('hcm-jobs-page a.row[href$="/other"]')).not.toContainText(replaced);
        await expect(page.getByRole('button', { name: text(lang, 'adminContent.jobs.retry'), exact: true })).toBeEnabled();
    },
);

/** Opens job `id` failed with `code`: its sentence names both figures, and the button opens the folded computer's card. */
async function expectNoRoomFix(page: Page, lang: 'ro' | 'en', content: ContentWorld, id: string, code: ApiCode): Promise<void> {
    await page.goto(content.address(lang, `jobs/${id}`, { map: false }));
    const alert = page.locator('hcm-jobs-page .alert');
    await expect(alert).toContainText(translateApiError(lang, code, NO_ROOM));
    await expect(alert).toContainText('421.0');
    await expect(alert).toContainText('84.0');
    const card = page.locator('hcm-jobs-page details[data-computer]');
    // Folded, as the admin leaves it (it opens wide and stays folded on a phone): the button must open it again.
    await card.evaluate((details: HTMLDetailsElement) => {
        details.open = false;
    });
    await expect(card).not.toHaveAttribute('open', '');
    await page.getByRole('button', { name: text(lang, 'adminContent.jobs.freeSpace') }).click();
    await expect(card).toHaveAttribute('open', '');
    await expect(card).toBeInViewport();
}

type ApiCode = Parameters<typeof translateApiError>[1];

const NO_ROOM = { needed: '421.0', free: '84.0', folder: '/srv/hcm' };

test(
    "A job that ran out of disk says how much it needs, import or join, and opens the computer's card; another failure has no such button",
    { tag: ['@S-A186-HAPPY-NO-ROOM-FIX', '@S-A186-BAD-NO-ROOM-FIX'] },
    async ({ page, lang, content }) => {
        await seedCity(content, AT);
        const failure = { status: 'failed', attempt: 1, createdBy: content.uid, steps: STEPS_OF_FAILED };
        const noRoom = (code: ApiCode): Record<string, unknown> => ({ error: { code, message: 'no room', params: NO_ROOM } });
        await seedJob(content, 'noroom', { ...IMPORT, ...failure, versionId: 'noroom', ...noRoom('apiError.imagery.importNoRoom') }, AT);
        const join = { type: 'layer-join', params: { parts: [{ layerId: 'aerial-1974' }] }, layerId: 'aerial-1974', versionId: 'join' };
        const joinSteps = Object.fromEntries(
            JOB_STEPS['layer-join'].map((step, index) => [step, { status: ['done', 'failed'][index] ?? 'pending' }]),
        );
        await seedJob(content, 'joinroom', { ...join, ...failure, steps: joinSteps, ...noRoom('apiError.imagery.joinNoRoom') }, AT);
        await seedJob(
            content,
            'corrupt',
            {
                ...IMPORT,
                ...failure,
                versionId: 'corrupt',
                error: { code: 'apiError.imagery.archiveCorrupt', message: 'the archive could not be read' },
            },
            AT,
        );

        await expectNoRoomFix(page, lang, content, 'noroom', 'apiError.imagery.importNoRoom');
        await expectStateSound(page, adminVisit('imagery.job-failed', lang));
        await expectNoRoomFix(page, lang, content, 'joinroom', 'apiError.imagery.joinNoRoom');

        await page.goto(content.address(lang, 'jobs/corrupt', { map: false }));
        await expect(page.locator('hcm-jobs-page .alert')).toBeVisible();
        await expect(page.locator('hcm-jobs-page [data-to-computer="delete"]')).toHaveCount(0);
    },
);

test(
    'The Jobs filter keeps what is typed and narrows the list to the job',
    { tag: ['@S-A18-HAPPY-JOBS-FILTER', '@S-A18-BAD-JOBS-FILTER-NONE'] },
    async ({ page, lang, content }) => {
        await seedCity(content, AT);
        for (const wait of WAITS) {
            await seedJob(
                content,
                wait.id,
                {
                    ...IMPORT,
                    status: wait.status,
                    waitReason: wait.waitReason,
                    versionId: wait.id,
                    retryAt: RETRY_AT,
                    createdBy: content.uid,
                },
                AT,
            );
        }
        await page.goto(content.address(lang, 'jobs', { map: false }));
        const rows = page.locator('ul.rows > li');
        await expect(rows).toHaveCount(WAITS.length);
        const box = page.getByRole('searchbox', { name: text(lang, 'adminContent.common.filterLabel') });

        // Typed key by key, as a person types: the text stays in the box and the list keeps only that job.
        await box.click();
        await page.keyboard.type('units');
        await expect(box).toHaveValue('units');
        await expect(rows).toHaveCount(1);
        // A job changes while the filter is on (the list is live): the typed text and the narrowed list stay.
        await seedJob(content, 'usgs', { ...IMPORT, status: 'running', versionId: 'usgs', createdBy: content.uid, progress: 0.4 }, AT);
        await expect(page.locator('ul.rows')).toBeVisible();
        await expect(box).toHaveValue('units');
        await expect(rows).toHaveCount(1);
        // Back from a job's page, the box still holds the text.
        // The job's page first, then back: a Back sent before the click's address change went one entry too far (the NUC, 2026-12-02).
        await rows.first().getByRole('link').first().click();
        await expect(page).toHaveURL(/jobs\/[^/?#]+/);
        await page.goBack();
        await expect(box).toHaveValue('units');
        await expect(rows).toHaveCount(1);

        // Bad: a text no job has says so and Clear filter brings every job back.
        await box.fill('nothing-like-this');
        await expect(page.getByText(text(lang, 'adminContent.common.filterNone', { query: 'nothing-like-this' }))).toBeVisible();
        await page.getByRole('button', { name: text(lang, 'adminContent.common.filterReset') }).click();
        await expect(box).toHaveValue('');
        await expect(rows).toHaveCount(WAITS.length);
    },
);

// 2026-12-03: 15 heavy jobs waited a day while every computer was on Quiet, and nothing said why; Jobs said "32 running".
test(
    'A heavy job waiting while every computer is on Quiet says so and opens the Computers card; a deletion reads scheduled',
    { tag: ['@S-A186-HAPPY-HEAVY-QUIET', '@S-A186-BAD-HEAVY-QUIET-NONE'] },
    async ({ page, lang, content }) => {
        await seedCity(content, AT);
        const join = { type: 'layer-join', params: { parts: [{ layerId: 'aerial-1974' }] }, layerId: 'aerial-1974', versionId: 'quiet' };
        const queued = { status: 'queued', runOn: 'local', attempt: 0, retryAt: RETRY_AT, createdBy: content.uid };
        await seedJob(content, 'quiet', { ...join, ...queued, waitReason: 'heavy-quiet' }, AT);
        await seedJob(content, 'plain', { ...IMPORT, ...queued, versionId: 'plain', waitReason: 'worker' }, AT);
        await seedJob(content, 'deletion', { type: 'layer-delete', params: { layerId: 'old' }, ...queued, dispatchAt: RETRY_AT }, AT);

        await page.goto(content.address(lang, 'jobs/quiet', { map: false }));
        await expect(page.locator('hcm-jobs-page [data-wait="heavy-quiet"]')).toHaveText(
            text(lang, 'adminContent.imagery.wait.heavyQuiet'),
        );
        await expect(page.locator('hcm-jobs-page .pane .chips .tag')).toContainText(text(lang, 'adminContent.jobs.status.queued'));
        const card = page.locator('hcm-jobs-page details[data-computer]');
        await card.evaluate((details: HTMLDetailsElement) => {
            details.open = false;
        });
        await page.getByRole('button', { name: text(lang, 'adminContent.jobs.openComputers') }).click();
        await expect(card).toHaveAttribute('open', '');
        await expectStateSound(page, adminVisit('imagery.job-heavy-quiet', lang));

        // Waiting for a computer as usual: no Quiet line, no button; the deletion waiting for its date reads scheduled.
        await page.goto(content.address(lang, 'jobs/plain', { map: false }));
        await expect(page.getByRole('heading', { name: text(lang, 'adminContent.jobs.type.usgsImport') })).toBeVisible();
        await expect(page.locator('hcm-jobs-page [data-wait="heavy-quiet"]')).toHaveCount(0);
        await expect(page.locator('hcm-jobs-page [data-to-computer="tune"]')).toHaveCount(0);
        await page.goto(content.address(lang, 'jobs/deletion', { map: false }));
        await expect(page.locator('hcm-jobs-page .pane .chips .tag')).toContainText(text(lang, 'adminContent.jobs.status.scheduledDelete'));
    },
);

// 2026-12-07: archive series waited a day for their paused computer and said nothing; now Jobs names the computer.
test(
    'A series waiting for a computer that is away names it and opens the Computers card; one waiting for its copy does not',
    { tag: ['@S-A120-HAPPY-ARCHIVE-HOLDER-JOBS', '@S-A120-BAD-ARCHIVE-HOLDER-JOBS'] },
    async ({ page, lang, content }) => {
        await seedCity(content, AT);
        const series = { type: 'archive-series', params: { archiveId: 'ar-1', seriesId: 's-0123456789ab' }, layerId: 'aerial-1974' };
        const queued = { status: 'queued', runOn: 'local', attempt: 0, retryAt: RETRY_AT, createdBy: content.uid, localOnly: true };
        await seedJob(content, 'away', { ...series, ...queued, versionId: 'away', waitReason: 'archive-holder', waitHost: 'NUC' }, AT);
        await seedJob(content, 'nameless', { ...series, ...queued, versionId: 'nameless', waitReason: 'archive-holder' }, AT);
        await seedJob(content, 'copy', { ...series, ...queued, versionId: 'copy', waitReason: 'archive-copy' }, AT);

        await page.goto(content.address(lang, 'jobs/away', { map: false }));
        await expect(page.locator('hcm-jobs-page [data-wait="archive-holder"]')).toHaveText(
            text(lang, 'adminContent.imagery.wait.archiveHolder', { computer: 'NUC' }),
        );
        const card = page.locator('hcm-jobs-page details[data-computer]');
        await card.evaluate((details: HTMLDetailsElement) => {
            details.open = false;
        });
        await page.getByRole('button', { name: text(lang, 'adminContent.jobs.openComputers') }).click();
        await expect(card).toHaveAttribute('open', '');
        await expectStateSound(page, adminVisit('imagery.job-archive-holder', lang));

        // Bad: with no name the line still reads whole, and a series only waiting for its copy has no button to the card.
        await page.goto(content.address(lang, 'jobs/nameless', { map: false }));
        await expect(page.locator('hcm-jobs-page [data-wait="archive-holder"]')).toHaveText(
            text(lang, 'adminContent.imagery.wait.archiveHolderAway'),
        );
        await page.goto(content.address(lang, 'jobs/copy', { map: false }));
        await expect(page.locator('hcm-jobs-page [data-wait="archive-copy"]')).toHaveText(
            text(lang, 'adminContent.imagery.wait.archiveCopy'),
        );
        await expect(page.locator('hcm-jobs-page [data-to-computer="tune"]')).toHaveCount(0);
    },
);

test(
    "A failed job's reason is a sentence with its next step, never a key or an exception",
    { tag: ['@S-A186-HAPPY', '@S-A186-BAD-RAW-MESSAGE'] },
    async ({ page, lang, content }) => {
        await seedCity(content, AT);
        const failed = { status: 'failed', attempt: 1, createdBy: content.uid };
        const gone = 'apiError.imagery.joinPartGone';
        const frame = { frame: 'DS1103-1058DF027' };
        const join = { type: 'layer-join', layerId: 'kh-4b-1968', params: { parts: [], maxzoom: 17 }, versionId: 'join' };
        await seedJob(content, 'join', { ...join, ...failed, error: { code: gone, message: gone, params: frame } }, AT);
        const crash = { code: 'usgs.down', message: 'ZeroDivisionError: division by zero' };
        await seedJob(content, 'crash', { ...IMPORT, ...failed, versionId: 'crash', error: crash }, AT);

        // The frame that changed is named, and what to choose next said.
        await page.goto(content.address(lang, 'jobs/join', { map: false }));
        await expect(page.getByText(translateApiError(lang, gone, frame))).toBeVisible();
        await expect(page.getByText('apiError')).toHaveCount(0);

        await page.goto(content.address(lang, 'jobs/crash', { map: false }));
        await expect(page.getByText(translateApiError(lang, 'apiError.internal'))).toBeVisible();
        await expect(page.getByText('ZeroDivisionError')).toHaveCount(0);
        await expect(page.getByText('apiError')).toHaveCount(0);
    },
);
