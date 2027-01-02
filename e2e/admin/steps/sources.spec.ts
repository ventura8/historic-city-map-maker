import { COUNTRY_SEEDS } from '@hcm/shared/country-seeds';
import { DEFAULT_SOURCES } from '@hcm/shared/sources';
import type { Locator, Page } from '@playwright/test';

import { imageryText, readyImagery } from '../specs/imagery/world.js';
import { PROJECT_CITY } from '../support/content.js';
import { FUNCTIONS_TIMEOUT_MS, type EmulatorWorld } from '../support/emulators.js';
import { setupText, shellText, sourcesText, templatePattern } from '../support/i18n.js';
import { SetupPage, standInProviderPages } from '../support/setup-page.js';
import { seedClaimedCity, seedSetupStatus, STEPS_AT } from '../support/steps.js';
import { ADMIN_LOCK, adminPath, expect, test } from '../support/test.js';

// One admin test at a time (the emulators are one Firebase project): see ADMIN_LOCK.
test.describe.configure({ lock: ADMIN_LOCK });

/**
 * The Setup Assistant's Platform and Sources cards beyond the journey's happy path (behaviours A180, A181, A183, A184;
 * docs/research/M28-sources.md), on a claimed map whose owner has not chosen the sources yet: what a switch turned off takes
 * with it (the USGS step, paid scans, Imagery's Find and local import), each source's account with its next action, a save
 * the rules refuse, the country's list not there yet or unreadable, a place with no email, and what a translation provider
 * does not say.
 */
test.use({ persona: 'owner', mapOwner: 'owner' });

const OK = { state: 'ok', checkedAt: STEPS_AT };
const INSTALLED = {
    server: { state: 'installed', checkedAt: STEPS_AT.toISOString() },
    site: { state: 'installed', checkedAt: STEPS_AT.toISOString() },
};
const CITY = `cities/${PROJECT_CITY}`;
/** The list of the city's country, as `ops.tick` writes it. */
const COUNTRY = 'countrySources/RO';

/** Every required step but USGS's done; `areas` replaces any of them. */
async function seedSteps(emulators: EmulatorWorld, owner: string, areas: Readonly<Record<string, unknown>> = {}): Promise<void> {
    await seedSetupStatus(emulators, owner, {
        mapbox: { ...OK, user: 'e2e-mapbox' },
        usgs: { state: 'missing' },
        install: INSTALLED,
        ...areas,
    });
}

/** Romania's list with the websites' last answers: every place answered but those of `silent`. */
async function seedCountry(emulators: EmulatorWorld, silent: readonly string[]): Promise<void> {
    const seed = COUNTRY_SEEDS['RO'];
    await emulators.setDocument(COUNTRY, {
        country: 'RO',
        language: 'ro',
        cities: [PROJECT_CITY],
        places: (seed?.places ?? []).map((place) => ({ ...place, reachable: !silent.includes(place.id) })),
        origin: 'curated',
        factsCheckedOn: seed?.factsCheckedOn,
        refreshedAt: STEPS_AT,
        updatedBy: 'system:ops',
        updatedAt: STEPS_AT,
    });
}

/** Setup with the Sources card open. */
async function sourcesCard(page: Page, lang: 'ro' | 'en'): Promise<Locator> {
    await page.goto(adminPath(lang, 'setup/sources'));
    return new SetupPage(page, lang).show('sources');
}

function source(card: Locator, id: string): Locator {
    return card.locator(`[data-source="${id}"]`);
}

/** A source's switch, by the source's name. */
function toggle(card: Locator, lang: 'ro' | 'en', id: 'usgs' | 'usgsOrders' | 'landsat' | 'archives' | 'cloudAi'): Locator {
    return card.getByRole('switch', { name: sourcesText(lang, `adminSources.${id}.title`), exact: true });
}

function saveButton(card: Locator, lang: 'ro' | 'en'): Locator {
    return card.getByRole('button', { name: sourcesText(lang, 'adminSources.save'), exact: true });
}

/** The steps the header counts (`{done} of {total} steps done`). */
async function totalSteps(page: Page, lang: 'ro' | 'en'): Promise<number> {
    const counted = page
        .locator('hcm-setup-page')
        .getByText(templatePattern(setupText(lang, 'adminSetup.progress', { done: '\u0000', total: '\u0000' })));
    const [, total] = (await counted.first().innerText()).match(/\d+/g) ?? [];
    return Number(total);
}

test.beforeEach(async ({ page, adminWorld, upstream }) => {
    await seedClaimedCity(adminWorld.emulators, adminWorld.accounts.owner.uid);
    await upstream.scenario('google.provisioned', 'server');
    await standInProviderPages(page.context(), ['https://ers.cr.usgs.gov']);
});

test(
    'Without the USGS photos and Landsat the USGS step leaves the list, and Setup and Home read done',
    { tag: ['@S-A180-HAPPY-USGS-LEFT-OUT', '@S-A180-BAD-USGS-OFF'] },
    async ({ page, lang, adminWorld }) => {
        await seedSteps(adminWorld.emulators, adminWorld.accounts.owner.uid);
        const card = await sourcesCard(page, lang);
        const setup = new SetupPage(page, lang);
        await expect(setup.card('usgs')).toBeVisible();
        await expect(page.locator('hcm-setup-page .ready')).toHaveCount(0);
        const before = await totalSteps(page, lang);

        // Paid scans follow the declassified photos: on with them, off and disabled without, with the reason.
        await toggle(card, lang, 'usgsOrders').click();
        await expect(toggle(card, lang, 'usgsOrders')).toHaveAttribute('aria-checked', 'true');
        await toggle(card, lang, 'usgs').click();
        await expect(toggle(card, lang, 'usgsOrders')).toHaveAttribute('aria-checked', 'false');
        await expect(toggle(card, lang, 'usgsOrders')).toBeDisabled();
        await expect(source(card, 'usgsOrders')).toContainText(sourcesText(lang, 'adminSources.needsUsgs'));

        await toggle(card, lang, 'landsat').click();
        await saveButton(card, lang).click();
        await setup.expectState('sources', 'ok');
        await expect(setup.card('usgs')).toHaveCount(0);
        await expect(page.locator('hcm-setup-page .ready')).toHaveText(setupText(lang, 'adminSetup.ready'));
        expect(await totalSteps(page, lang)).toBe(before - 1);
        expect((await adminWorld.emulators.document(CITY))?.['sources']).toMatchObject({ usgs: false, usgsOrders: false, landsat: false });
        // The server's "done" reads `setup/status`: USGS is recorded for later there.
        await expect
            .poll(async () => (await adminWorld.emulators.document('setup/status'))?.['usgs'])
            .toMatchObject({ state: 'missing', postponedAt: expect.anything() });

        // Setup is done, so an empty address opens Home.
        await page.goto(adminPath(lang));
        await expect(page.locator('hcm-home-page')).toBeVisible();
    },
);

test.describe('an admin whose access went', () => {
    test.use({ persona: 'admin', admins: ['admin'] });

    test(
        'A choice the database refuses stays on the switches, and the card says what to do',
        { tag: '@S-A180-BAD-SAVE-REFUSED' },
        async ({ page, lang, adminWorld, consoleErrors }) => {
            const logged: string[] = [];
            page.on('console', (message) => logged.push(message.text()));
            await seedSteps(adminWorld.emulators, adminWorld.accounts.owner.uid);
            const card = await sourcesCard(page, lang);
            await toggle(card, lang, 'landsat').click();
            await adminWorld.emulators.deleteDocument(`admins/${adminWorld.accounts.admin.uid}`);

            await saveButton(card, lang).click();

            await expect(card.getByRole('alert')).toHaveText(setupText(lang, 'adminSetup.sources.saveFailed'));
            await expect(toggle(card, lang, 'landsat')).toHaveAttribute('aria-checked', 'false');
            await expect(saveButton(card, lang)).toBeEnabled();
            expect(await adminWorld.emulators.document(CITY)).not.toHaveProperty('sources');
            expect(logged.filter((line) => line.includes('setup.sources.saveFailed') && line.includes('permission-denied'))).toHaveLength(
                1,
            );
            consoleErrors.takeMatching(/status of 40[13]/);
        },
    );

    test(
        'The country list not written yet says it comes within the hour; a refused read says what to do, and the step stays',
        { tag: '@S-A183-BAD-NOT-YET' },
        async ({ page, lang, adminWorld, consoleErrors }) => {
            const { emulators, accounts } = adminWorld;
            await seedSteps(emulators, accounts.owner.uid);
            await emulators.updateFields(CITY, { sources: { ...DEFAULT_SOURCES } }, ['sources']);
            const card = await sourcesCard(page, lang);
            await expect(card.locator('[data-finder="none"]')).toContainText(sourcesText(lang, 'adminSources.finder.none'));
            await expect(card.locator('[data-place]')).toHaveCount(0);

            await emulators.deleteDocument(`admins/${accounts.admin.uid}`);
            await card.getByRole('button', { name: setupText(lang, 'adminSetup.recheck'), exact: true }).click();

            await expect(card.locator('[data-finder="failed"]')).toContainText(sourcesText(lang, 'adminSources.finder.failed'));
            await new SetupPage(page, lang).expectState('sources', 'ok');
            consoleErrors.takeMatching(/status of 40[13]/);
        },
    );
});

test(
    "A chosen source's account: needed with both next actions, waiting for USGS's approval, then signed in",
    { tag: '@S-A180-HAPPY-ACCOUNT-STATES' },
    async ({ page, lang, adminWorld }) => {
        const owner = adminWorld.accounts.owner.uid;
        await seedSteps(adminWorld.emulators, owner);
        const needed = source(await sourcesCard(page, lang), 'usgs');
        await expect(needed.locator('[data-account="needed"]')).toContainText(sourcesText(lang, 'adminSources.account.needed'));
        await expect(needed.getByRole('link', { name: sourcesText(lang, 'adminSources.account.usgs.signUp') })).toHaveAttribute(
            'href',
            /^https:\/\/ers\.cr\.usgs\.gov\/register/,
        );
        await expect(needed.getByRole('link', { name: sourcesText(lang, 'adminSources.account.usgs.open') })).toHaveAttribute(
            'href',
            '#/setup/usgs',
        );

        await seedSteps(adminWorld.emulators, owner, {
            usgs: {
                state: 'pending',
                checkedAt: STEPS_AT,
                role: 'search',
                detail: 'apiError.usgs.accessPending',
                pendingSince: STEPS_AT,
            },
        });
        await page.reload();
        const waiting = source(await sourcesCard(page, lang), 'usgs');
        await expect(waiting.locator('[data-account="waiting"]')).toContainText(sourcesText(lang, 'adminSources.account.waiting'));
        await expect(waiting).toContainText(sourcesText(lang, 'adminSources.account.usgs.wait'));

        await seedSteps(adminWorld.emulators, owner, { usgs: { ...OK, role: 'download' } });
        await page.reload();
        const signedIn = source(await sourcesCard(page, lang), 'usgs');
        await expect(signedIn.locator('[data-account="signedIn"]')).toContainText(sourcesText(lang, 'adminSources.account.signedIn'));
        await expect(signedIn.getByRole('link', { name: sourcesText(lang, 'adminSources.account.usgs.open') })).toHaveCount(0);
    },
);

test(
    'The cloud AI without a billing account sends to the billing step; a platform section to do offers its sign-up page',
    { tag: ['@S-A180-BAD-ACCOUNT-BILLING', '@S-A181-BAD-SIGN-UP'] },
    async ({ page, lang, adminWorld }) => {
        await seedSteps(adminWorld.emulators, adminWorld.accounts.owner.uid, {
            billing: { state: 'missing' },
            mapbox: { state: 'missing' },
        });
        const card = await sourcesCard(page, lang);
        await expect(source(card, 'cloudAi').locator('[data-account]')).toHaveCount(0);
        await toggle(card, lang, 'cloudAi').click();
        await expect(source(card, 'cloudAi').locator('[data-account="needed"]')).toBeVisible();
        const billing = source(card, 'cloudAi').getByRole('link', { name: sourcesText(lang, 'adminSources.account.google.open') });
        await expect(billing).toHaveAttribute('href', '#/setup/billing');
        await billing.click();
        const setup = new SetupPage(page, lang);
        await expect(setup.open('billing')).toBeVisible();

        const mapbox = (await setup.show('platform')).locator('[data-platform="mapbox"]');
        await expect(mapbox).toContainText(sourcesText(lang, 'adminSources.platform.status.toDo'));
        const name = `${sourcesText(lang, 'adminSources.platform.signUp')}: ${sourcesText(lang, 'adminSources.platform.mapbox.title')}`;
        const signUp = mapbox.getByRole('link', { name });
        await expect(signUp).toHaveAttribute('href', /^https:\/\/account\.mapbox\.com\/auth\/signup/);
        await expect(signUp).toHaveAttribute('target', '_blank');
        // The app asks for no Mapbox password: the section has no field at all.
        await expect(mapbox.locator('input')).toHaveCount(0);
    },
);

test(
    'A place with no email prints its request, a silent website is said so, and a provider that states no limit is not guessed for',
    { tag: ['@S-A183-BAD-NO-EMAIL', '@S-A184-BAD-UNSTATED'] },
    async ({ page, lang, adminWorld }) => {
        await seedSteps(adminWorld.emulators, adminWorld.accounts.owner.uid);
        await seedCountry(adminWorld.emulators, ['anrBucharest']);
        // The browser's print dialog is the browser's own: the page only says it was asked for.
        await page.addInitScript(() => {
            window.print = () => {
                document.documentElement.dataset['printed'] = 'yes';
            };
        });
        const card = await sourcesCard(page, lang);

        const ancpi = card.locator('[data-place="ancpi"]');
        await ancpi.locator('[data-guide="offline"] summary').click();
        await expect(ancpi).toContainText(sourcesText(lang, 'adminSources.offline.noEmail'));
        await expect(ancpi.getByRole('link', { name: sourcesText(lang, 'adminSources.offline.send') })).toHaveCount(0);
        await ancpi.getByRole('button', { name: sourcesText(lang, 'adminSources.offline.print') }).click();
        await expect(page.locator('html')).toHaveAttribute('data-printed', 'yes');

        const unreachable = sourcesText(lang, 'adminSources.finder.unreachable');
        await expect(card.locator('[data-place="anrBucharest"]')).toContainText(unreachable);
        await expect(ancpi).not.toContainText(unreachable);

        const memory = card.locator('[data-translation="myMemory"]');
        await expect(memory).toContainText(sourcesText(lang, 'adminSources.tr.over.unknown'));
        await expect(memory).toContainText(sourcesText(lang, 'adminSources.tr.privacy.unknown'));
        await expect(card.locator('[data-translation="googleTranslate"]')).toContainText(sourcesText(lang, 'adminSources.tr.over.billed'));
    },
);

test(
    'Landsat alone keeps Find; without it and the USGS photos Find says why, and without scanned maps so does Upload',
    { tag: ['@S-A180-HAPPY-IMAGERY-GATED', '@S-A180-BAD-IMAGERY-OFF'] },
    async ({ page, lang, adminWorld, mockApiRequest, upstream }) => {
        const { emulators } = adminWorld;
        const choose = (changes: Readonly<Record<string, boolean>>): Promise<void> =>
            emulators.updateFields(CITY, { sources: { ...DEFAULT_SOURCES, ...changes } }, ['sources']);
        await readyImagery({ emulators, api: mockApiRequest, upstream }, adminWorld.accounts.owner.uid);
        await choose({ usgs: false });
        await page.goto(adminPath(lang, 'imagery'));
        const list = page.getByRole('list', { name: imageryText(lang, 'adminContent.imagery.scenesLabel') });
        await expect(list.getByRole('link').first()).toBeVisible({ timeout: FUNCTIONS_TIMEOUT_MS });
        await expect(page.locator('[data-sources-off]')).toHaveCount(0);

        await choose({ usgs: false, landsat: false, archives: false });
        await page.reload();
        const off = page.locator('[data-sources-off="find"]');
        await expect(off).toBeVisible();
        await expect(off.getByRole('link')).toHaveAttribute('href', '#/setup/sources');
        await expect(list).toHaveCount(0);

        await page.goto(adminPath(lang, 'imagery/upload'));
        await expect(page.locator('[data-sources-off="archives"]').getByRole('link')).toHaveAttribute('href', '#/setup/sources');
        await expect(page.locator('hcm-archive-panel')).toHaveCount(0);
    },
);

test(
    "Settings' list ends with the map's sources, which open the Sources step",
    { tag: '@S-A180-HAPPY-SETTINGS-ROW' },
    async ({ page, lang, adminWorld }) => {
        await seedSteps(adminWorld.emulators, adminWorld.accounts.owner.uid);
        await page.goto(adminPath(lang, 'settings'));
        const rows = page.locator('hcm-settings-page').getByRole('link');
        await expect(rows.last()).toHaveAttribute('href', '#/setup/sources');
        await rows.last().click();
        await expect(new SetupPage(page, lang).open('sources')).toBeVisible();
        await expect(page.getByRole('link', { name: shellText(lang, 'adminShell.nav.setup'), exact: true }).first()).toHaveAttribute(
            'aria-current',
            'page',
        );
    },
);
