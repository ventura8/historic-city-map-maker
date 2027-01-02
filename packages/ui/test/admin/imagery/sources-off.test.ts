/**
 * M28 (`docs/research/M28-sources.md` §6): Imagery follows the map's sources. Find needs the USGS frames or Landsat; the local
 * import needs "Your scanned maps"; a part that is off says why and links Setup → Sources.
 */
import { axeViolations } from '@hcm/test-support/axe';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { cleanup, deep, deepAll } from '../shell/fake-app.js';
import { defineImagery, imageryPage, imageryState } from './fixtures.js';

describe('<hcm-imagery-page>: the sources', () => {
    beforeAll(defineImagery);
    afterEach(cleanup);

    it('happyPath_landsatAloneKeepsFind @S-A180-HAPPY-IMAGERY-GATED', async () => {
        const { element } = await imageryPage(imageryState({ sources: { usgs: false, landsat: true, spot: false, archives: true } }));

        expect(deepAll(element, '[data-sources-off]')).toEqual([]);
        expect(deepAll(element, '.filters')).not.toEqual([]);
    });

    it('badPath_withoutUsgsAndLandsatFindSaysWhyAndLinksSources @S-A180-BAD-IMAGERY-OFF', async () => {
        const { element } = await imageryPage(imageryState({ sources: { usgs: false, landsat: false, spot: false, archives: true } }));

        const off = deep(element, '[data-sources-off="find"]');
        expect(off.textContent).toContain('Turn one of them on in Setup → Sources.');
        expect(off.querySelector('a')?.getAttribute('href')).toBe('#/setup/sources');
        expect(await axeViolations(element)).toEqual([]);
    });

    it('badPath_withoutScannedMapsTheLocalImportIsOff', async () => {
        const { element } = await imageryPage(
            imageryState({ tab: 'upload', sources: { usgs: true, landsat: true, spot: false, archives: false } }),
            {
                params: ['upload'],
            },
        );

        expect(deep(element, '[data-sources-off="archives"]').textContent).toContain('Setup → Sources');
        expect(deepAll(element, 'hcm-archive-panel')).toEqual([]);
    });

    it('happyPath_addSheetsOpensTheLocalImportForThatLayer_andBadPath_withoutScannedMapsItIsOff', async () => {
        const target = { layerId: 'plan-1911', versionId: 'ar-1' };
        const { element } = await imageryPage(imageryState({ tab: 'upload', addSheets: target }), { params: ['upload'] });
        const replace = deep(element, 'hcm-local-replace') as HTMLElement & { layerId: string; versionId: string };
        expect([replace.layerId, replace.versionId]).toEqual(['plan-1911', 'ar-1']);
        cleanup();
        const off = await imageryPage(
            imageryState({ tab: 'upload', addSheets: target, sources: { usgs: true, landsat: true, spot: false, archives: false } }),
            { params: ['upload'] },
        );

        expect(deepAll(off.element, 'hcm-local-replace')).toEqual([]);
        expect(deep(off.element, '[data-sources-off="archives"]').textContent).toContain('Setup → Sources');
    });
});
