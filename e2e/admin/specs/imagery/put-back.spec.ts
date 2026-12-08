import { expectStateSound } from '../../../support/state-check.js';
import { adminVisit } from '../../../tour/states.js';
import { FUNCTIONS_TIMEOUT_MS } from '../../support/emulators.js';
import { readDocument, updateDocument } from '../../support/imagery-store.js';
import { ADMIN_LOCK, adminPath, expect, test } from '../../support/test.js';
import { PUBLISH_TIMEOUT_MS } from './layer.js';
import { detail, importFromList, imageryText, publishedLayer, readyImagery } from './world.js';

// One admin test at a time: the import runs in the server's upstream world and reads setup/status.
test.describe.configure({ lock: ADMIN_LOCK });

/**
 * Put back this version (behaviour A231, lesson 759; docs/research/M12-own-tiles.md §8): a free scene is published from the city's own
 * bucket, then an older version of the same layer is written beside it, superseded, its tiles the same public archive (what a version
 * replaced by a bad republish leaves). On its page the owner chooses Put back this version; the question names both versions and their
 * checkpoint errors, and `imagery.makeLive` in the Functions emulator makes it the layer's current version again.
 */
test.use({ persona: 'owner', mapOwner: 'owner' });

const SCENE = 'DS1035-1057DA023';
const OLDER = { ro: 'Planul 1994, prima versiune', en: 'Plan of 1994, first version' } as const;

/** The published version and, written beside it, an older one of the same layer (superseded, its checkpoint error 8.2 m). */
async function publishedAndOlder(
    fixtures: Parameters<typeof readyImagery>[0],
    page: Parameters<typeof importFromList>[0],
    lang: 'ro' | 'en',
    uid: string,
    own: (published: Record<string, unknown>) => Record<string, unknown>,
) {
    const imagery = await readyImagery(fixtures, uid, { publishThroughMapbox: false }, { published: true });
    const liveId = await importFromList(page, lang, SCENE);
    const layer = await publishedLayer(imagery, liveId, PUBLISH_TIMEOUT_MS);
    const path = (id: string): string => `cities/${imagery.city}/layerVersions/${id}`;
    const published = (await readDocument(path(liveId))) ?? {};
    const olderId = `${liveId}-older`;
    const georef = { ...(published['georef'] as Record<string, unknown>), checkpointRmseM: 8.2 };
    const older = { ...published, label: OLDER, state: 'superseded', georef, own: own(published) };
    await updateDocument(path(olderId), older, Object.keys(older));
    return { imagery, layer, liveId, olderId, published };
}

test(
    'Put back this version names both versions and their errors, then the layer shows the older one again',
    { tag: ['@S-A231-HAPPY-MAKE-LIVE'] },
    async ({ page, lang, adminWorld, mockApiRequest, upstream }) => {
        test.setTimeout(420_000);
        const fixtures = { emulators: adminWorld.emulators, api: mockApiRequest, upstream };
        const world = await publishedAndOlder(
            fixtures,
            page,
            lang,
            adminWorld.accounts.owner.uid,
            (published) => published['own'] as Record<string, unknown>,
        );

        await page.goto(adminPath(lang, `imagery/version/${world.olderId}`));
        await detail(page)
            .getByRole('button', { name: imageryText(lang, 'adminContent.imagery.makeLive') })
            .click();

        const dialog = page.locator('hcm-imagery-page hcm-confirm-dialog');
        await expect(dialog).toContainText(OLDER[lang]);
        await expect(dialog).toContainText(String(world.layer.label[lang]));
        await expect(dialog).toContainText((8.2).toLocaleString(lang));
        await expectStateSound(page, adminVisit('imagery.version-put-back', lang));
        await dialog.getByRole('button', { name: imageryText(lang, 'adminContent.imagery.makeLive') }).click();

        const layerPath = `cities/${world.imagery.city}/layers/${world.layer.id}`;
        await expect
            .poll(async () => (await adminWorld.emulators.document(layerPath))?.['currentVersion'], { timeout: FUNCTIONS_TIMEOUT_MS })
            .toBe(world.olderId);
        expect((await world.imagery.version(world.olderId))?.['state']).toBe('published');
        expect((await world.imagery.version(world.liveId))?.['state']).toBe('superseded');
    },
);

test(
    'A superseded version whose tiles were removed offers no Put back and says to choose Calibrate again',
    { tag: ['@S-A231-BAD-TILES-GONE'] },
    async ({ page, lang, adminWorld, mockApiRequest, upstream, consoleErrors }) => {
        test.setTimeout(420_000);
        const fixtures = { emulators: adminWorld.emulators, api: mockApiRequest, upstream };
        const removedAt = { seconds: 1_790_000_000, nanoseconds: 0 };
        const world = await publishedAndOlder(fixtures, page, lang, adminWorld.accounts.owner.uid, (published) => ({
            ...(published['own'] as Record<string, unknown>),
            removedAt,
        }));

        await page.goto(adminPath(lang, `imagery/version/${world.olderId}`));

        await expect(detail(page).getByText(imageryText(lang, 'adminContent.imagery.makeLiveGone'))).toBeVisible();
        await expect(detail(page).getByRole('button', { name: imageryText(lang, 'adminContent.imagery.makeLive') })).toHaveCount(0);
        const layer = await adminWorld.emulators.document(`cities/${world.imagery.city}/layers/${world.layer.id}`);
        expect(layer?.['currentVersion']).toBe(world.liveId);
        // The page's preview of a version whose tiles are gone is refused (apiError.imagery.tilesGone): the browser logs that answer.
        await expect.poll(() => consoleErrors.takeMatching(/status of 400 .*imagery-previewUrl/).length).toBeGreaterThan(0);
    },
);
