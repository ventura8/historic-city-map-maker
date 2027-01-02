import { ADMIN_LOCK, adminPath, expect, test } from '../../support/test.js';
import { FUNCTIONS_TIMEOUT_MS } from '../../support/emulators.js';
import { templatePattern } from '../../support/i18n.js';
import { imageryText, readyImagery } from './world.js';

// One admin test at a time: the Imagery area reads setup/status and the city's versions.
test.describe.configure({ lock: ADMIN_LOCK });

/**
 * A KH-5 Argon frame imported as KH-4A Corona (behaviour A187, the admin sweep of 2026-11-14): Work names it after its own camera,
 * keeps it under Too coarse for streets with the reason, and asks nothing of the owner, beside a frame really at work.
 */
test.use({ persona: 'owner', mapOwner: 'owner' });

const AT = new Date('2026-11-14T09:00:00.000Z');
const ARGON = { entityId: 'DS09059A041MC015', acquisitionDate: '1963-08-21' };
const CORONA = { entityId: 'DS1035-1057DA023', acquisitionDate: '1966-07-12' };

test(
    'An Argon frame imported as Corona is named Argon and set aside as too coarse, with the reason',
    { tag: ['@S-A187-HAPPY-NAMED-ARGON', '@S-A187-BAD-TOO-COARSE'] },
    async ({ page, lang, adminWorld, mockApiRequest, upstream }) => {
        const fixtures = { emulators: adminWorld.emulators, api: mockApiRequest, upstream };
        const imagery = await readyImagery(fixtures, adminWorld.accounts.owner.uid);
        const frames = [
            { id: 'argon', state: 'processing', scene: ARGON, ro: 'KH-4A Corona, 21 august 1963', en: 'KH-4A Corona, 21 August 1963' },
            { id: 'corona', state: 'processing', scene: CORONA, ro: 'KH-4A Corona, 12 iulie 1966', en: 'KH-4A Corona, 12 July 1966' },
        ];
        for (const { id, state, scene, ro, en } of frames) {
            const year = Number(scene.acquisitionDate.slice(0, 4));
            await imagery.seedVersion(
                id,
                {
                    ...{ layerId: `layer-${id}`, origin: 'usgs', state, year, date: scene.acquisitionDate, sensor: 'KH-4A' },
                    ...{ label: { ro, en }, source: { kind: 'usgs', dataset: 'corona2', sensor: 'KH-4A', ...scene } },
                },
                AT,
            );
        }

        await page.goto(adminPath(lang, 'imagery'));
        await page
            .getByRole('radio', { name: templatePattern(imageryText(lang, 'adminContent.imagery.tab.work', { count: '\u0000' })) })
            .click();

        const coarse = page.getByRole('region', { name: imageryText(lang, 'adminContent.imagery.tooCoarse'), exact: true });
        await expect(coarse).toContainText(imageryText(lang, 'adminContent.imagery.tooCoarseNote'), { timeout: FUNCTIONS_TIMEOUT_MS });
        await expect(coarse.getByRole('link')).toHaveCount(1);
        await expect(coarse.getByRole('link')).toContainText(lang === 'ro' ? 'KH-5 Argon, 21 august 1963' : 'KH-5 Argon, 21 August 1963');
        // Under In progress is only the Corona frame, and nothing waits for the owner.
        const progress = page.getByRole('region', { name: imageryText(lang, 'adminContent.imagery.inProgress'), exact: true });
        await expect(progress.getByRole('link')).toHaveCount(1);
        await expect(progress).not.toContainText('Argon');
        await expect(page.getByRole('region', { name: imageryText(lang, 'adminContent.imagery.needsYou'), exact: true })).toHaveCount(0);
    },
);
