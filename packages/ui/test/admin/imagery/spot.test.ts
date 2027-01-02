/**
 * M32 (`docs/research/M32-spot.md` §4): SPOT in the Imagery area: a chip once the source is on, the search offered with no USGS account, a
 * search CNES did not answer, Import without USGS's approval, and a refused import that leads to the key's box.
 */
import { axeViolations } from '@hcm/test-support/axe';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { datasetText } from '../../../src/admin/imagery/imagery-text.js';
import { SCENE_USE_CHUNK } from '../../../src/admin/imagery/scene-detail.js';
import { cleanup, deep, deepAll } from '../shell/fake-app.js';
import {
    click,
    defineImagery,
    imageryPage,
    imageryState,
    jobView,
    nth,
    ready,
    scene,
    versionPage,
    versionView,
} from './fixtures.js';

const ON = { usgs: false, landsat: false, spot: true, archives: true };
const SPOT_CHIP = 6;
const SCENE = scene({ id: '20942599107140921302P', dataset: 'SWH_SPOT123_L1', sensor: 'SPOT2', sensorName: 'SPOT 2' });

describe('<hcm-imagery-page>: SPOT', () => {
    beforeAll(async () => {
        await defineImagery();
        await SCENE_USE_CHUNK.load();
    });
    afterEach(cleanup);

    it('happyPath_withNoUsgsAccountSpotIsSearchedAndFilteredByOneChip @S-A244-HAPPY-NO-USGS', async () => {
        const { element, area } = await imageryPage(imageryState({ usgs: 'missing', sources: ON }));
        const chip = nth(element, '.filters hcm-chip', SPOT_CHIP) as HTMLElement & { label: string };

        click(chip);

        expect(deepAll(element, '[data-state="usgs-missing"]')).toEqual([]);
        expect(chip.label).toBe('SPOT');
        expect(area.calls).toContain('setFilters {"datasets":["SWH_SPOT123_L1","SWH_SPOT4_L1","SWH_SPOT5_L1"]}');
        expect(datasetText('en', 'SWH_SPOT5_L1')).toContain('SPOT 5');
        expect(await axeViolations(element)).toEqual([]);
    });

    it('happyPath_aSpotSceneOffersImportWithoutUsgsApproval @S-A244-HAPPY-IMPORT', async () => {
        const { element } = await imageryPage(
            imageryState({
                usgs: 'missing',
                sources: ON,
                detail: { kind: 'scene', id: SCENE.id },
                visible: [SCENE],
                scenes: ready([SCENE]),
            }),
            {
                params: ['scene', SCENE.id],
            },
        );

        expect(deepAll(element, '[data-state="downloads-pending"]')).toEqual([]);
        expect(deepAll(element, 'hcm-button[icon="download"]').length).toBeGreaterThan(0);
        expect(deep(element, '[data-state="no-preview"]').textContent).toContain('SPOT');
        expect(deepAll(element, '[data-state="browse-unavailable"]')).toEqual([]);
    });

    it('badPath_anImportWithoutTheKeyLinksToItsBox @S-A244-BAD-NO-KEY', async () => {
        const importRefusal = { id: SCENE.id, notice: { key: 'apiError.geodes.notConfigured' as const } };
        const { element } = await imageryPage(
            imageryState({
                usgs: 'missing',
                sources: ON,
                importRefusal,
                detail: { kind: 'scene', id: SCENE.id },
                visible: [SCENE],
                scenes: ready([SCENE]),
            }),
            { params: ['scene', SCENE.id] },
        );

        expect(deep(element, 'a[href="#/setup/sources"]').textContent.trim()).not.toBe('');
    });

    it.each(['missing', 'invalid'] as const)(
        'badPath_withUsgs_%s_besideSpotItSaysWhatIsMissingAndLinksToItsStep @S-A244-BAD-USGS-MISSING',
        async (usgs) => {
            const { element } = await imageryPage(imageryState({ usgs, sources: { ...ON, usgs: true } }));

            const note = deep(element, '[data-state="usgs-left-out"]');
            expect(note.textContent).toContain('USGS');
            expect(note.querySelector('a')?.getAttribute('href')).toBe('#/setup/usgs');
            expect(await axeViolations(element)).toEqual([]);
        },
    );

    it('happyPath_nothingIsSaidOfUsgsWhenItsSourcesAreOffOrItAnswers @S-A244-HAPPY-NO-USGS', async () => {
        const off = await imageryPage(imageryState({ usgs: 'missing', sources: ON }));
        expect(deepAll(off.element, '[data-state="usgs-left-out"]')).toEqual([]);
        cleanup();

        const connected = await imageryPage(imageryState({ usgs: 'ok', sources: { ...ON, usgs: true } }));
        expect(deepAll(connected.element, '[data-state="usgs-left-out"]')).toEqual([]);
    });

    it.each([
        ['apiError.geodes.keyRefused', 1],
        ['apiError.geodes.unavailable', 0],
    ] as const)('badPath_aVersionThatFailedWith_%s_has_%i_linkToTheKeyBox @S-A244-BAD-KEY-REFUSED', async (key, links) => {
        const error = { notice: { key }, message: 'HTTP 403' };
        const failed = jobView({ status: 'failed', finished: true, retryable: true, error });
        const page = versionPage({}, versionView({ state: 'failed', error: { key } }), failed);

        const { element } = await imageryPage(imageryState({ sources: ON, version: page }), { params: ['version', 'job-1966'] });

        expect(deepAll(element, '[data-version] a[href="#/setup/sources"]')).toHaveLength(links);
    });

    it('badPath_aSearchCnesDidNotAnswerSaysSoAndOffersTryAgain @S-A244-BAD-SEARCH', async () => {
        const search = { phase: 'failed' as const, found: null, error: { key: 'apiError.geodes.unavailable' as const } };
        const { element } = await imageryPage(imageryState({ sources: ON, search: { ...imageryState().search, ...search } }));

        const alert = deep(element, '[data-state="search-error"]');
        expect(alert.textContent).toContain('CNES');
        expect(alert.querySelector('hcm-button')).not.toBeNull();
    });
});
