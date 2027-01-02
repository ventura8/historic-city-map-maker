import type { Page } from '@playwright/test';

import { NEWER_SERVER_RELEASE, OLDER_SERVER_RELEASE } from '@hcm/test-support/fakes';

import { contentFlowBudget } from '../../../../packages/admin/src/content/budgets.js';
import type { Recorder } from '../../../support/network.js';
import { setupText } from '../../support/i18n.js';
import { installState, recordsSettled, serveInstallBundle, submittedBuilds, trackRecords } from '../../support/install.js';
import { SetupPage } from '../../support/setup-page.js';
import { seedClaimedCity, seedSetupStatus, STEPS_AT, withConsent } from '../../support/steps.js';
import { ADMIN_LOCK, expect, test } from '../../support/test.js';

// One admin test at a time (the emulators are one Firebase project): see ADMIN_LOCK.
test.describe.configure({ lock: ADMIN_LOCK });

/**
 * A server Setup recorded as newer than the admin (behaviour A55; the live map of 2026-12-03: functions built without their
 * commit): a redeploy since may have put this admin's release in place, so Update the map and Check again look at it again
 * with the click's token. Now this admin's, the pipeline's update goes; still newer, nothing is installed over it.
 */
test.use({ persona: 'owner', mapOwner: 'owner' });

const OK = { state: 'ok', checkedAt: STEPS_AT };
const RECORDED = STEPS_AT.toISOString();

test.beforeEach(async ({ page, adminWorld, upstream }) => {
    trackRecords(page);
    await seedClaimedCity(adminWorld.emulators, adminWorld.accounts.owner.uid, true);
    await upstream.scenario('google.provisioned', 'server');
    await upstream.scenario('google.provisioned', 'browser');
    await upstream.scenario('install.provisioned', 'browser');
    await upstream.scenario('cloud-run.pipelineJobsOlderRelease', 'browser');
    await seedSetupStatus(adminWorld.emulators, adminWorld.accounts.owner.uid, {
        mapbox: { ...OK, user: 'e2e-mapbox' },
        usgs: OK,
        install: {
            server: { state: 'newerInstalled', release: NEWER_SERVER_RELEASE, checkedAt: RECORDED },
            pipeline: { state: 'updateAvailable', release: OLDER_SERVER_RELEASE, checkedAt: RECORDED },
            site: { state: 'installed', checkedAt: RECORDED },
        },
    });
    await serveInstallBundle(page);
});

// A record cut off by the page's end would hold `setup/status` in the emulator for the next test.
test.afterEach(async ({ page }) => {
    await recordsSettled(page);
});

/**
 * Setup settled at its first step not done, Analytics, whose card asks for settings this world's project has none of (a 400
 * the browser logs). A card clicked before Setup opened its own keeps Analytics closed, and the question is never asked.
 */
async function openedAtAnalytics(page: Page, lang: 'ro' | 'en', consoleErrors: Recorder): Promise<SetupPage> {
    const answered = page.waitForResponse(
        (response) => response.url().endsWith('/setup-analyticsConfig') && response.request().method() === 'POST',
    );
    const setup = new SetupPage(page, lang);
    await setup.visit('analytics');
    expect((await answered).status()).toBe(400);
    await expect.poll(() => consoleErrors.takeMatching(/setup-analyticsConfig/).length).toBeGreaterThan(0);
    return setup;
}

test(
    "Update the map looks at the recorded server again: it runs this admin's release now, and the pipeline's update is submitted",
    { tag: '@S-A55-HAPPY-RECHECK-NEWER' },
    async ({ page, lang, consent, inputBudget, upstream, consoleErrors }) => {
        await upstream.scenario('cloud-functions.deployedAdminRelease', 'browser');
        const setup = await openedAtAnalytics(page, lang, consoleErrors);
        const pipeline = await setup.show('pipeline');
        const update = pipeline.getByRole('button', { name: setupText(lang, 'adminSetup.install.updateAction') });
        await expect(update).toBeVisible();

        await withConsent(
            page,
            consent,
            update,
            inputBudget.flow('updateMap', contentFlowBudget('updateMap')),
            inputBudget.flow('updateMapConsent', 1),
        );

        await expect.poll(async () => (await submittedBuilds(upstream)).map((build) => build.target)).toEqual(['pipeline']);
        const deploy = await setup.show('deploy');
        await expect(installState(deploy)).toContainText(setupText(lang, 'adminSetup.install.state.installed'));
        await expect(deploy.getByRole('button', { name: setupText(lang, 'adminSetup.install.over.action') })).toHaveCount(0);
    },
);

test(
    'A server still newer after Check again keeps its note and Install this release anyway, and nothing is submitted',
    { tag: '@S-A55-BAD-RECHECK-NEWER' },
    async ({ page, lang, consent, setupBudget, upstream, consoleErrors }) => {
        await upstream.scenario('cloud-functions.deployedNewerRelease', 'browser');
        const setup = await openedAtAnalytics(page, lang, consoleErrors);
        const deploy = await setup.show('deploy');
        const newer = setupText(lang, 'adminSetup.install.newer', { release: NEWER_SERVER_RELEASE });
        await expect(deploy).toContainText(newer);

        const recheck = deploy.getByRole('button', { name: setupText(lang, 'adminSetup.recheck') });
        await withConsent(page, consent, recheck, setupBudget.inputs('deploy'), setupBudget.consents('deploy', 1));

        // The look took Google's answer over the record: the card no longer says when Setup last saw it.
        await expect.poll(async () => (await upstream.calls('browser', 'cloud-functions.list')).length).toBeGreaterThan(0);
        await expect(deploy).toContainText(newer);
        await expect(deploy.getByRole('button', { name: setupText(lang, 'adminSetup.install.over.action') })).toBeVisible();
        expect(await submittedBuilds(upstream)).toEqual([]);
    },
);
