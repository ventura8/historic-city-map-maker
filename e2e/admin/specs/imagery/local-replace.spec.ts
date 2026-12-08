import { translateAdminArchiveReplace, type AdminArchiveReplaceKey } from '@hcm/shared/admin-archive-replace';

import type { Locator, Page } from '@playwright/test';

import { expectStateSound } from '../../../support/state-check.js';
import { adminVisit } from '../../../tour/states.js';
import { FUNCTIONS_TIMEOUT_MS } from '../../support/emulators.js';
import type { ImageryWorld } from '../../support/imagery.js';
import { ADMIN_LOCK, adminPath, expect, test } from '../../support/test.js';
import { seedLayer } from '../settings/world.js';
import { imageryText, readyImagery } from './world.js';

// One admin test at a time: a queued replacement counts against the city's waiting items.
test.describe.configure({ lock: ADMIN_LOCK });

/**
 * Replace layers from files on a computer (docs/research/M20-import-local.md §23; behaviour A236): the owner pastes one line a layer
 * in Imagery, Upload, Queue calls `imagery.queueLocalReplace` in the Functions emulator, and each queued item shows where it is as the
 * computer's worker moves it (the worker is the boundary: its moves are written here as its callables write them).
 */
test.use({ persona: 'owner', mapOwner: 'owner' });

const NOW = new Date();
const PATH = '/home/owner/Downloads/plan-1911.tif';

function text(lang: 'ro' | 'en', key: AdminArchiveReplaceKey, params?: Readonly<Record<string, string>>): string {
    return translateAdminArchiveReplace(lang, key, params);
}

async function openCard(page: Page, lang: 'ro' | 'en'): Promise<Locator> {
    await page.goto(adminPath(lang, 'imagery'));
    await page.getByRole('radio', { name: imageryText(lang, 'adminContent.imagery.tab.upload') }).click();
    return page.locator('hcm-local-replace');
}

/** An item as the worker's callables leave it. */
async function moveItem(imagery: ImageryWorld, id: string, fields: Readonly<Record<string, unknown>>): Promise<void> {
    await imagery.cityWorld.emulators.updateFields(`cities/${imagery.city}/localImports/${id}`, { ...fields, updatedAt: NOW }, [
        ...Object.keys(fields),
        'updatedAt',
    ]);
}

async function itemIds(imagery: ImageryWorld): Promise<string[]> {
    return Object.keys(await imagery.cityWorld.emulators.collection(`cities/${imagery.city}/localImports`));
}

test(
    'Paste a layer and its file, Queue, and the item says where it is until its version waits for approval',
    {
        tag: ['@S-A236-HAPPY-CARD', '@S-A236-HAPPY-PICKER', '@S-A236-BAD-PICKER', '@S-A236-HAPPY-QUEUE'],
    },
    async ({ page, lang, adminWorld, mockApiRequest, upstream }) => {
        const owner = adminWorld.accounts.owner.uid;
        const imagery = await readyImagery({ emulators: adminWorld.emulators, api: mockApiRequest, upstream }, owner);
        await seedLayer(imagery.cityWorld, 'plan-1911', NOW);

        const worker = { uid: owner, version: '1', startedAt: NOW, lastSeenAt: NOW, state: 'idle', updatedAt: NOW, updatedBy: owner };
        const workers = `cities/${imagery.city}/workers`;
        await imagery.cityWorld.emulators.setDocument(`${workers}/w-0123456789abcdef`, { ...worker, host: 'nuc' });
        await imagery.cityWorld.emulators.setDocument(`${workers}/w-fedcba9876543210`, { ...worker, host: 'old', revokedAt: NOW });
        const card = await openCard(page, lang);
        await expect(card.getByText(text(lang, 'adminArchive.replace.none'))).toBeVisible({ timeout: FUNCTIONS_TIMEOUT_MS });
        const picker = card.getByLabel(text(lang, 'adminArchive.replace.computer'));
        await picker.selectOption('nuc');
        await expect(picker.locator('option[value="old"]')).toHaveCount(0);
        await card.getByLabel(text(lang, 'adminArchive.replace.label')).fill(`plan-1911\t${PATH}`);
        await card.getByRole('button', { name: text(lang, 'adminArchive.replace.queue') }).click();

        await expect(card.getByText(text(lang, 'adminArchive.replace.queued', { count: '1' }))).toBeVisible({
            timeout: FUNCTIONS_TIMEOUT_MS,
        });
        await expect(card.getByText(text(lang, 'adminArchive.replace.state.queued', { computer: 'nuc' }))).toBeVisible();
        await expect(card.getByText(PATH)).toBeVisible();
        const [id] = await itemIds(imagery);
        expect(id).toMatch(/^li-[0-9a-z]+-plan-1911$/);
        await moveItem(imagery, id ?? '', { state: 'waiting', jobId: 'ar-mwzz0000-s-plan-1911', workerId: 'w-0123456789abcdef' });
        const open = card.getByRole('link', { name: text(lang, 'adminArchive.replace.state.waiting') });
        await expect(open).toHaveAttribute('href', '#/imagery/version/ar-mwzz0000-s-plan-1911');
        await expectStateSound(page, adminVisit('archive.replace-queued', lang));
    },
);

test(
    'Lines that do not parse queue nothing, a busy layer is refused, and a file the computer refused says what to do',
    {
        tag: ['@S-A236-BAD-CARD', '@S-A236-BAD-QUEUE-LAYER'],
    },
    async ({ page, lang, adminWorld, mockApiRequest, upstream, consoleErrors }) => {
        const owner = adminWorld.accounts.owner.uid;
        const imagery = await readyImagery({ emulators: adminWorld.emulators, api: mockApiRequest, upstream }, owner);
        await seedLayer(imagery.cityWorld, 'plan-1911', NOW, { pendingVersion: 'rg-other' });
        await imagery.cityWorld.emulators.setDocument(`cities/${imagery.city}/localImports/li-mwzz0000-plan-1895`, {
            ...{ layerId: 'plan-1895', path: '/home/owner/.ssh/id_rsa', state: 'failed', reason: 'outside-folders' },
            ...{ createdBy: owner, createdAt: NOW, updatedBy: owner, updatedAt: NOW },
        });

        const card = await openCard(page, lang);
        const why = text(lang, 'adminArchive.replace.why.outsideFolders');
        await expect(card.getByText(text(lang, 'adminArchive.replace.state.failed', { why }))).toBeVisible({
            timeout: FUNCTIONS_TIMEOUT_MS,
        });
        const rows = card.getByLabel(text(lang, 'adminArchive.replace.label'));
        const queue = card.getByRole('button', { name: text(lang, 'adminArchive.replace.queue') });
        await rows.fill(`plan-1911 ${PATH}`);
        await queue.click();
        await expect(card.getByText(text(lang, 'adminArchive.replace.badLines', { lines: '1' }))).toBeVisible();
        await rows.fill(`plan-1911\t${PATH}`);
        await queue.click();
        await expect(card.getByRole('alert')).toContainText(/\S/, { timeout: FUNCTIONS_TIMEOUT_MS });
        await expect(rows).toHaveValue(`plan-1911\t${PATH}`);
        // The refusal is the callable's 400, which the browser logs; it is the point of this step.
        expect(consoleErrors.takeMatching(/imagery-queueLocalReplace/)).toHaveLength(1);
        expect(await itemIds(imagery)).toEqual(['li-mwzz0000-plan-1895']);
        await expectStateSound(page, adminVisit('archive.replace-failed', lang));
    },
);
