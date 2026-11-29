/**
 * 2026-11-29: an archive version waiting for points, with its scan stored, offers **Keep as a map picture**
 * (`imagery.keepMapPicture`, `functions/src/imagery/map-picture.ts`); any other version does not.
 */
import { axeViolations } from '@hcm/test-support/axe';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import type { ImageryIntentsPort, ImageryViewState, VersionViewPort } from '../../../src/admin/imagery/imagery-port.js';
import type { FakeArea } from '../editing/fake-area.js';
import { cleanup, deepAll } from '../shell/fake-app.js';
import { button, click, defineImagery, imageryPage, imageryState, jobView, versionPage, versionView } from './fixtures.js';

const VERSION = { kind: 'version' as const, id: 'job-1966' };
const LABEL = 'Keep as a map picture';

function calls(area: FakeArea<ImageryViewState, ImageryIntentsPort>): readonly string[] {
    return area.calls.filter((call) => call === 'keepMapPicture');
}

async function parkedScan(overrides: Partial<VersionViewPort>) {
    const job = jobView({ status: 'awaiting_gcps', waitReason: 'gcps' });
    const version = versionView({ state: 'needs_gcps', origin: 'archive', hasScan: true, ...overrides });
    return imageryPage(imageryState({ detail: VERSION, version: versionPage({}, version, job) }));
}

function offered(element: HTMLElement): boolean {
    return deepAll(element, 'hcm-button').some((found) => found.textContent.includes(LABEL));
}

describe('imagery: keep an archive scan waiting for points as a map picture', () => {
    beforeAll(defineImagery);
    afterEach(cleanup);

    it('happyPath_aParkedArchiveScanOffersKeepAsAMapPicture @S-A120-HAPPY-MAP-PICTURE-BUTTON', async () => {
        const { element, area } = await parkedScan({});

        click(button(element, LABEL));

        expect(calls(area)).toEqual(['keepMapPicture']);
        expect((await axeViolations(element)).join('\n')).toBe('');
    });

    it.each([
        ['a USGS frame', { origin: 'usgs' }],
        ['no stored scan', { hasScan: false }],
        ['already on the map', { state: 'published' }],
    ] as const)('badPath_noMapPictureFor_%s @S-A120-BAD-MAP-PICTURE-BUTTON', async (_name, overrides) => {
        const { element } = await parkedScan(overrides);

        expect(offered(element)).toBe(false);
    });
});
