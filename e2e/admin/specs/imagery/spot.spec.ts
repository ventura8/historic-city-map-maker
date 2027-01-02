import { SPOT_ATTRIBUTION } from '@hcm/shared';
import { DEFAULT_SOURCES } from '@hcm/shared/sources';
import type { Page } from '@playwright/test';

import { expectStateSound } from '../../../support/state-check.js';
import { adminVisit } from '../../../tour/states.js';
import { PROJECT_CITY } from '../../support/content.js';
import { FUNCTIONS_TIMEOUT_MS, type EmulatorWorld } from '../../support/emulators.js';
import type { ImageryWorld } from '../../support/imagery.js';
import { SetupPage } from '../../support/setup-page.js';
import { seedClaimedCity, seedSetupStatus } from '../../support/steps.js';
import { ADMIN_LOCK, adminPath, expect, test } from '../../support/test.js';
import { PUBLISH_TIMEOUT_MS } from './layer.js';
import {
    cardImport,
    closeImportNotice,
    detail,
    errorText,
    imageryText,
    publishedLayer,
    readyImagery,
    sceneLink,
    sceneList,
    versionIdOf,
} from './world.js';

// One admin test at a time: the harvest and the imports run in the server's upstream world and read setup/status.
test.describe.configure({ lock: ADMIN_LOCK });

/**
 * CNES's SPOT scenes (behaviour A244, docs/research/M32-spot.md §4): a map whose SPOT source is on, with no USGS account, lists the scene
 * the GEODES stand-in answers; Import runs in Google Cloud under the Etalab licence and publishes it with CNES's credit; without the
 * owner's key Import says so and leads to its box; a CNES site that does not answer is named.
 */
test.use({ persona: 'owner', mapOwner: 'owner' });

const SCENE = '20942599107140921302P';
const CITY = `cities/${PROJECT_CITY}`;

async function spotAlone(emulators: EmulatorWorld): Promise<void> {
    await emulators.updateFields(CITY, { sources: { ...DEFAULT_SOURCES, usgs: false, landsat: false, spot: true } }, ['sources']);
}

/** A revision of its own (`setup/status.secretsRev`): a functions instance drops the key an earlier test left it. */
const NO_KEY_REV = 32;

/** A SPOT import that failed because CNES refused the key. */
async function seedRefusedKey(imagery: ImageryWorld): Promise<void> {
    const at = new Date();
    const scene = { entityId: SCENE, dataset: 'SWH_SPOT123_L1', sensor: 'SPOT2' } as const;
    const error = { code: 'apiError.geodes.keyRefused', message: 'CNES refused the key (HTTP 403)' };
    const made = { layerId: 'spot2-1991', year: 1991, date: '1991-07-14' } as const;
    await imagery.seedVersion(
        'refused-1',
        {
            ...{ ...made, origin: 'usgs', state: 'failed', sensor: 'SPOT2', error: { code: error.code } },
            source: { kind: 'usgs', ...scene, acquisitionDate: made.date },
            label: { ro: 'SPOT 2, 14 iulie 1991', en: 'SPOT 2, 14 July 1991' },
        },
        at,
    );
    const job = { type: 'usgs-import', status: 'failed', runOn: 'cloud', params: scene, error } as const;
    await imagery.seedJob('refused-1', { ...job, layerId: made.layerId, versionId: 'refused-1' }, at);
}

/** Find SPOT photos, as the owner of a map without a USGS account does. */
async function findScenes(page: Page, lang: 'ro' | 'en'): Promise<void> {
    await page.goto(adminPath(lang, 'imagery'));
    await page
        .getByRole('button', { name: imageryText(lang, 'adminContent.imagery.search'), exact: true })
        .first()
        .click();
}

test(
    'A SPOT scene is found, imported in Google Cloud and published with the credit CNES asks for',
    { tag: ['@S-A244-HAPPY-SEARCH', '@S-A244-HAPPY-IMPORT', '@S-A244-HAPPY-CREDIT'] },
    async ({ page, lang, adminWorld, mockApiRequest, upstream }) => {
        test.setTimeout(420_000);
        const fixtures = { emulators: adminWorld.emulators, api: mockApiRequest, upstream };
        const imagery = await readyImagery(fixtures, adminWorld.accounts.owner.uid, {}, { published: true });
        await spotAlone(adminWorld.emulators);

        await findScenes(page, lang);
        await expect(sceneLink(page, lang, SCENE)).toBeVisible({ timeout: FUNCTIONS_TIMEOUT_MS });
        await expect(sceneList(page, lang).getByRole('link')).toHaveCount(1);
        await expectStateSound(page, adminVisit('imagery.results-spot', lang));

        await cardImport(page, lang, SCENE).click();
        await expect(page).toHaveURL(/#\/imagery\/version\//, { timeout: FUNCTIONS_TIMEOUT_MS });
        await closeImportNotice(page, lang);
        const versionId = versionIdOf(page);
        expect(await imagery.job(versionId)).toMatchObject({ runOn: 'cloud', params: { dataset: 'SWH_SPOT123_L1' } });
        const layer = await publishedLayer(imagery, versionId, PUBLISH_TIMEOUT_MS);

        expect(await adminWorld.emulators.document(`${CITY}/layers/${layer.id}`)).toMatchObject({
            kind: 'satellite',
            attribution: SPOT_ATTRIBUTION,
            rights: { licence: 'etalab-2.0', author: 'CNES' },
        });
    },
);

test(
    'With no USGS account SPOT is searched; Import without the CNES key says so and opens its box',
    { tag: ['@S-A244-HAPPY-NO-USGS', '@S-A244-BAD-NO-KEY'] },
    async ({ page, lang, adminWorld, upstream, consoleErrors }) => {
        const { emulators, accounts } = adminWorld;
        await seedClaimedCity(emulators, accounts.owner.uid);
        await seedSetupStatus(emulators, accounts.owner.uid, { usgs: { state: 'missing' }, secretsRev: NO_KEY_REV });
        await upstream.scenario('google.provisioned', 'server');
        await spotAlone(emulators);

        await findScenes(page, lang);
        await sceneLink(page, lang, SCENE).click({ timeout: FUNCTIONS_TIMEOUT_MS });
        await detail(page)
            .getByRole('button', { name: imageryText(lang, 'adminContent.imagery.import') })
            .click();

        await expect(detail(page).getByText(errorText(lang, 'apiError.geodes.notConfigured'))).toBeVisible({
            timeout: FUNCTIONS_TIMEOUT_MS,
        });
        expect((await emulators.document(`${CITY}/usgsScenes/${SCENE}`))?.['status']).toBe('candidate');
        await detail(page).locator('a[href="#/setup/sources"]').click();
        await expect(new SetupPage(page, lang).open('sources')).toBeVisible();
        await expect(page.locator('#geodes-key')).toBeVisible();
        expect(consoleErrors.takeMatching(/status of 400 .*imagery-import/)).toHaveLength(1);
    },
);

test(
    'With USGS on but not connected, Find says its photos are missing and opens its step',
    { tag: '@S-A244-BAD-USGS-MISSING' },
    async ({ page, lang, adminWorld }) => {
        const { emulators, accounts } = adminWorld;
        await seedClaimedCity(emulators, accounts.owner.uid);
        await seedSetupStatus(emulators, accounts.owner.uid, { usgs: { state: 'missing' } });
        await emulators.updateFields(CITY, { sources: { ...DEFAULT_SOURCES, spot: true } }, ['sources']);

        await page.goto(adminPath(lang, 'imagery'));

        const note = page.locator('[data-state="usgs-left-out"]');
        await expect(note).toContainText(imageryText(lang, 'adminContent.spot.usgsMissing'));
        await expectStateSound(page, adminVisit('imagery.find-spot-only', lang));
        await note.getByRole('link').click();
        await expect(new SetupPage(page, lang).open('usgs')).toBeVisible();
    },
);

test(
    'A key CNES refused is said on the version, with a link to its box',
    { tag: '@S-A244-BAD-KEY-REFUSED' },
    async ({ page, lang, adminWorld, mockApiRequest, upstream }) => {
        const fixtures = { emulators: adminWorld.emulators, api: mockApiRequest, upstream };
        const imagery = await readyImagery(fixtures, adminWorld.accounts.owner.uid);
        await spotAlone(adminWorld.emulators);
        await seedRefusedKey(imagery);

        await page.goto(adminPath(lang, 'imagery/version/refused-1'));

        await expect(detail(page).getByText(errorText(lang, 'apiError.geodes.keyRefused')).first()).toBeVisible();
        await detail(page).locator('a[href="#/setup/sources"]').click();
        await expect(page.locator('#geodes-key')).toBeVisible();
    },
);

test(
    'A CNES site that does not answer is named, and the search can be tried again',
    { tag: '@S-A244-BAD-SEARCH' },
    async ({ page, lang, adminWorld, mockApiRequest, upstream, consoleErrors }) => {
        await readyImagery({ emulators: adminWorld.emulators, api: mockApiRequest, upstream }, adminWorld.accounts.owner.uid);
        await spotAlone(adminWorld.emulators);
        await upstream.fail('geodes', 'unavailable', 'server');

        await findScenes(page, lang);

        const alert = page.locator('[data-state="search-error"]');
        await expect(alert).toContainText(errorText(lang, 'apiError.geodes.unavailable'), { timeout: FUNCTIONS_TIMEOUT_MS });
        await upstream.fail('geodes', null, 'server');
        expect(consoleErrors.takeMatching(/status of 503 .*imagery-search/).length).toBeGreaterThan(0);
        await alert.getByRole('button').click();
        await expect(sceneLink(page, lang, SCENE)).toBeVisible({ timeout: FUNCTIONS_TIMEOUT_MS });
    },
);
