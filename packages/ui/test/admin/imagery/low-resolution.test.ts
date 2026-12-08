/**
 * M20 §30 (`packages/ui/src/admin/imagery/low-resolution.ts`; the 1:2000 plan of 1994, published from a mosaic of shrunk sheets): an
 * archive version whose pixels look coarser than its originals says why on its approval card, links to Replace the layer image, and
 * Approve waits until the owner ticks that no sharper original exists.
 */
import { axeViolations } from '@hcm/test-support/axe';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import type { ImageryIntentsPort, ImageryViewState, VersionViewPort } from '../../../src/admin/imagery/imagery-port.js';
import { RECALIBRATE_CHUNK } from '../../../src/admin/imagery/recalibrate/lazy-recalibrate.js';
import type { FakeArea } from '../editing/fake-area.js';
import { cleanup, deep, deepAll } from '../shell/fake-app.js';
import { button, click, defineImagery, imageryPage, imageryState, versionPage, versionView } from './fixtures.js';

const VERSION = { kind: 'version' as const, id: 'job-1966' };
const SETTINGS = { autoPublish: true, rmseThresholdM: 15, targetYears: [1966], publishThroughMapbox: false };
const MOSAIC = {
    metresPerPixel: 1.02,
    crsMetresPerPixel: 1.43,
    width: 26_500,
    height: 31_000,
    expectedMetresPerPixel: 0.1693,
    concerns: ['coarse-for-scale', 'one-for-series'] as const,
};

function shown(version: VersionViewPort): ImageryViewState {
    return imageryState({ detail: VERSION, settings: SETTINGS, version: versionPage({}, version), image: { status: 'ready' } });
}

function approvals(area: FakeArea<ImageryViewState, ImageryIntentsPort>): readonly string[] {
    return area.calls.filter((call) => call.startsWith('approve'));
}

describe('<hcm-imagery-page>: a version coarser than its originals', () => {
    beforeAll(async () => {
        await defineImagery();
        await RECALIBRATE_CHUNK.load();
    });
    afterEach(cleanup);

    it('badPath_itSaysWhyAndApproveWaitsForTheBox @S-A120-BAD-LOW-RESOLUTION-UNCONFIRMED', async () => {
        const { element, area } = await imageryPage(shown(versionView({ origin: 'archive', nativeResolution: MOSAIC })));

        const block = deep(element, '[data-resolution-check="low"]');
        expect(block.textContent).toContain('This image looks less sharp than the map’s originals');
        expect(deep(block, '[data-concern="coarse-for-scale"]').textContent).toContain('A pixel covers 1 m');
        expect(deep(block, '[data-concern="coarse-for-scale"]').textContent).toContain('about 0.17 m');
        expect(deepAll(block, '[data-concern="one-for-series"]')).toHaveLength(1);
        expect(deep(block, 'a').getAttribute('href')).toBe('#/imagery/replace/kh-4a-1966');
        click(button(element, 'Approve and publish'));

        expect(approvals(area)).toEqual([]);
        expect(await axeViolations(block)).toEqual([]);
    });

    it('happyPath_onceTickedApproveGoesThrough @S-A120-HAPPY-LOW-RESOLUTION-CONFIRMED', async () => {
        const { element, area } = await imageryPage(shown(versionView({ origin: 'archive', nativeResolution: MOSAIC })));

        (deep(element, '[data-low-resolution-ok]') as HTMLInputElement).checked = true;
        click(button(element, 'Approve and publish'));

        expect(approvals(area)).toEqual(['approve false false true']);
    });

    it('happyPath_aZoomShortOfItsPixelsIsAReasonAndAUsgsFrameHasNone', async () => {
        const short = { metresPerPixel: 0.2, crsMetresPerPixel: 0.28, width: 9000, height: 9000 };
        const archive = await imageryPage(shown(versionView({ origin: 'archive', nativeResolution: short })));
        expect(deepAll(archive.element, '[data-concern="maxzoom-short"]')).toHaveLength(1);
        cleanup();

        const fine = await imageryPage(shown(versionView({ origin: 'archive', nativeResolution: { ...short, crsMetresPerPixel: 40 } })));
        expect(deepAll(fine.element, '[data-resolution-check]')).toHaveLength(0);
        cleanup();

        const frame = await imageryPage(shown(versionView({ nativeResolution: MOSAIC })));
        expect(deepAll(frame.element, '[data-resolution-check]')).toHaveLength(0);
        click(button(frame.element, 'Approve and publish'));
        expect(approvals(frame.area)).toEqual(['approve']);
    });

    it('badPath_aConcernWithoutAnExpectedPixelSaysADash', async () => {
        const unknown = { ...MOSAIC, expectedMetresPerPixel: undefined, concerns: ['coarse-for-scale'] as const };
        const { element } = await imageryPage(shown(versionView({ origin: 'archive', nativeResolution: unknown })));

        expect(deep(element, '[data-concern="coarse-for-scale"]').textContent).toContain('about – m');
    });
});
