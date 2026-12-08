/**
 * Put back this version on the version page (S-A231-*; lesson 759): offered for a superseded version whose own tiles are still
 * public, asked first, then `makeLive`; a superseded version whose tiles are gone says so and names Calibrate again; any other version
 * offers neither.
 */
import { axeViolations } from '@hcm/test-support/axe';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import type { VersionViewPort } from '../../../src/admin/imagery/imagery-port.js';
import { makeLiveParams as lazyParams } from '../../../src/admin/imagery/lazy-make-live.js';
import { makeLiveParams } from '../../../src/admin/imagery/make-live-question.js';
import { chunkLoader } from '../../../src/admin/imagery/orders/lazy-card.js';
import { cleanup, deep, deepAll, updated } from '../shell/fake-app.js';
import { button, click, defineImagery, imageryPage, imageryState, jobView, versionPage, versionView } from './fixtures.js';

const VERSION = { kind: 'version' as const, id: 'job-1966' };
const LABEL = 'Put back this version';
const DONE = jobView({ status: 'succeeded', finished: true, waitReason: null, progress: null });
const PUBLIC = 'https://storage.example/public/tiles/bucharest/l/job-1966.pmtiles';

function shown(version: Partial<VersionViewPort>, live: VersionViewPort | null = null) {
    return imageryState({ detail: VERSION, version: versionPage({ live }, versionView({ georef: null, ...version }), DONE) });
}

/** The fixture's fit with its checkpoint error set to `metres`. */
function measured(metres: number): VersionViewPort['georef'] {
    const georef = versionView().georef;
    return georef === null ? null : { ...georef, checkpointRmseM: metres };
}

/** The 1994 plan's bad republish, on the map now: its checkpoint error 41.5 m. */
const BAD_REPUBLISH = versionView({
    id: 'job-1994-b',
    label: { ro: 'Planul 1994', en: 'Plan of 1994' },
    year: 1994,
    date: null,
    state: 'published',
    georef: measured(41.5),
});

function liveButtons(element: HTMLElement): HTMLElement[] {
    return deepAll(element, 'hcm-button').filter((candidate) => candidate.textContent.trim() === LABEL);
}

describe('<hcm-imagery-page>: Put back this version', () => {
    beforeAll(defineImagery);
    afterEach(cleanup);

    it('happyPath_aSupersededVersionIsMadeLiveAfterTheQuestion @S-A231-HAPPY-MAKE-LIVE', async () => {
        const { element, area } = await imageryPage(
            shown({ state: 'superseded', publicUrl: PUBLIC, georef: measured(8.2) }, BAD_REPUBLISH),
            {
                params: ['version', VERSION.id],
            },
        );

        click(button(element, LABEL));
        await updated(element);
        const dialog = deep(element, 'hcm-confirm-dialog') as HTMLElement & { headline: string; body: string; confirmLabel: string };
        expect(dialog.headline).toBe('Put this version back on the map?');
        expect(dialog.body).toBe(
            'Shows KH-4A Corona, 12 July 1966, 1966-07-12 (checkpoint error 8.2 m) instead of Plan of 1994, 1994 (checkpoint error 41.5 m). ' +
                'The current one stays and can return.',
        );
        expect(dialog.confirmLabel).toBe(LABEL);
        expect(await axeViolations(element)).toEqual([]);
        click(deep(dialog, '.confirm'));
        await updated(element);

        expect(area.calls).toContain('makeLive');
    });

    it('badPath_tilesGoneSaysSoAndNamesCalibrateAgain @S-A231-BAD-TILES-GONE', async () => {
        const { element } = await imageryPage(shown({ state: 'superseded', publicUrl: null }), { params: ['version', VERSION.id] });

        expect(liveButtons(element)).toEqual([]);
        const note = deep(element, '.tiles-gone');
        expect(note.textContent).toContain('Its tiles were removed');
        expect(note.textContent).toContain('Calibrate again');
        expect(await axeViolations(element)).toEqual([]);
    });

    it.each<[VersionViewPort['state']]>([['published'], ['rejected'], ['awaiting_approval']])(
        'badPath_a%sVersionOffersNoMakeLive @S-A231-BAD-TILES-GONE',
        async (state) => {
            const { element } = await imageryPage(shown({ state, publicUrl: PUBLIC }), { params: ['version', VERSION.id] });

            expect(liveButtons(element)).toEqual([]);
            expect(deepAll(element, '.tiles-gone')).toEqual([]);
        },
    );
});

describe('<hcm-imagery-page>: Put back this version, the question before the layer is read', () => {
    beforeAll(defineImagery);
    afterEach(cleanup);

    it('badPath_anUnmeasuredVersionAndAnUnreadLayerAreNamedInPlainWords @S-A231-BAD-TILES-GONE', async () => {
        const { element } = await imageryPage(shown({ state: 'superseded', publicUrl: PUBLIC }), { params: ['version', VERSION.id] });

        click(button(element, LABEL));
        await updated(element);
        const dialog = deep(element, 'hcm-confirm-dialog') as HTMLElement & { body: string };
        expect(dialog.body).toContain('(checkpoint error not measured) instead of the version shown now (checkpoint error not measured).');
    });
});

describe('makeLiveParams', () => {
    it('badPath_noWordsBeforeThePutBackChunkIsIn', () => {
        const pending = chunkLoader(async () => new Promise<never>(() => undefined));
        expect(lazyParams('en', versionPage({ live: BAD_REPUBLISH }), pending)).toEqual({});
    });

    it('keeps the live comparison while the chosen document is missing', () => {
        const page = versionPage({ live: BAD_REPUBLISH });
        expect(makeLiveParams('en', { ...page, version: { ...page.version, doc: null } })).toEqual({
            chosen: '',
            chosenError: '',
            live: 'Plan of 1994, 1994',
            liveError: 'checkpoint error 41.5 m',
        });
    });

    it('badPath_noVersionPageNamesTheVersionShownNowInGeneralWords @S-A231-BAD-TILES-GONE', () => {
        expect(makeLiveParams('ro', null)).toEqual({
            chosen: '',
            chosenError: '',
            live: 'versiunii de acum',
            liveError: 'eroare la punctele de control nemăsurată',
        });
    });
});
