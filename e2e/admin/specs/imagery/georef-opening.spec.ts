import type { Page } from '@playwright/test';

import { FUNCTIONS_TIMEOUT_MS } from '../../support/emulators.js';
import type { ImageryWorld } from '../../support/imagery.js';
import { SCAN_SIZE } from '../../support/imagery-geometry.js';
import { ADMIN_LOCK, expect, test } from '../../support/test.js';
import { georeferencerReady, scanCentre, scanPane } from './georef.js';
import { detail, imageryText, importFromList, readyImagery, versionState } from './world.js';

// One admin test at a time: the import that needs points runs in the server's world and reads setup/status.
test.describe.configure({ lock: ADMIN_LOCK });

/**
 * Where the georeferencer's scan pane opens (behaviour A188, the admin sweep of 2026-11-14): on the first place the pipeline
 * expects the city on a whole frame (`calibration.expected`), as large as the pane holds it; with none, on the whole scan.
 */
test.use({ persona: 'owner', mapOwner: 'owner' });

const SCENE = 'DS1035-1057DA023';
/** Where the scene's corners put the city, most voted first, in the stand-in scan's pixels (1600 × 1200). */
const EXPECTED = [
    { x: 1000, y: 700, width: 400, height: 300 },
    { x: 100, y: 100, width: 400, height: 300 },
];

/** Imports the frame, leaves `calibration` on its version as the pipeline does, and opens its georeferencer. */
async function openWith(page: Page, lang: 'ro' | 'en', imagery: ImageryWorld, expected: readonly unknown[] | null): Promise<void> {
    await imagery.script({ attempts: [{ outcome: 'no-match' }] });
    const versionId = await importFromList(page, lang, SCENE);
    await expect(versionState(page, lang, 'adminContent.imagery.version.needsGcps')).toBeVisible({ timeout: FUNCTIONS_TIMEOUT_MS });
    const calibration = { how: 'none', refusal: 'no-votes', ...(expected === null ? {} : { expected }) };
    await imagery.cityWorld.emulators.updateFields(`cities/${imagery.city}/layerVersions/${versionId}`, { calibration }, ['calibration']);
    await detail(page)
        .getByRole('link', { name: imageryText(lang, 'adminContent.imagery.openGeoref') })
        .click();
    await georeferencerReady(page, lang);
}

/** The CSS pixels a scan pixel takes when `box` fills the pane as large as it fits. */
async function fittedScale(page: Page, lang: 'ro' | 'en', box: { readonly width: number; readonly height: number }): Promise<number> {
    const pane = await scanPane(page, lang).evaluate((element) => ({ width: element.clientWidth, height: element.clientHeight }));
    return Math.min(pane.width / box.width, pane.height / box.height);
}

test(
    'A whole strip opens zoomed on the place the city is expected at',
    { tag: '@S-A188-HAPPY-OPENS-ON-CITY' },
    async ({ page, lang, adminWorld, mockApiRequest, upstream }) => {
        test.setTimeout(180_000);
        const fixtures = { emulators: adminWorld.emulators, api: mockApiRequest, upstream };
        const imagery = await readyImagery(fixtures, adminWorld.accounts.owner.uid);
        await openWith(page, lang, imagery, EXPECTED);

        const shown = await scanCentre(page);
        expect(shown.x).toBeCloseTo(1200, 0);
        expect(shown.y).toBeCloseTo(850, 0);
        expect(shown.scale).toBeGreaterThan(2 * (await fittedScale(page, lang, SCAN_SIZE)));
    },
);

test(
    'With no expected place the whole scan is shown',
    { tag: '@S-A188-BAD-NO-EXPECTED' },
    async ({ page, lang, adminWorld, mockApiRequest, upstream }) => {
        test.setTimeout(180_000);
        const fixtures = { emulators: adminWorld.emulators, api: mockApiRequest, upstream };
        const imagery = await readyImagery(fixtures, adminWorld.accounts.owner.uid);
        await openWith(page, lang, imagery, null);

        const shown = await scanCentre(page);
        expect(shown.x).toBeCloseTo(SCAN_SIZE.width / 2, 0);
        expect(shown.y).toBeCloseTo(SCAN_SIZE.height / 2, 0);
        expect(shown.scale).toBeCloseTo(await fittedScale(page, lang, SCAN_SIZE), 2);
    },
);
