/**
 * Make this version the live one on the version page (`packages/admin/src/imagery/version.ts`, S-A231-*; lesson 759): `imagery.makeLive`
 * with the open version's id; a refusal (its tiles gone) stays on the card as its code's text.
 */
import { describe, expect, it, vi } from 'vitest';

import { VersionPage, type VersionPageState } from '../../src/imagery/version.js';
import { failure } from '../app/fakes.js';
import { layerDoc, LAYER_PATH } from '../layers/fixtures.js';
import { answer, callsOf, imageryWorld, VERSIONS, versionDoc } from './world.js';

const ID = 'job-1966-0712';

function page() {
    const world = imageryWorld();
    let state: VersionPageState | null = null;
    const version = new VersionPage(world.services, world.files, (next) => {
        state = next;
    });
    return { ...world, version, state: () => state };
}

describe('the version page: Put back this version', () => {
    it('happyPath_aSupersededVersionIsMadeLive @S-A231-HAPPY-MAKE-LIVE', async () => {
        const { version, store, callables, notices } = page();
        store.docs.set(VERSIONS(ID), versionDoc({ state: 'superseded' }));
        answer(callables, 'imagery.makeLive', () => ({ live: true }));
        version.show(ID);

        await expect(version.makeLive()).resolves.toBe(true);

        expect(callsOf(callables, 'imagery.makeLive')).toEqual([{ cityId: 'bucharest', versionId: ID }]);
        expect(notices.map((notice) => notice.key)).toEqual(['adminContent.imagery.notice.madeLive']);
    });

    it('happyPath_aSupersededVersionReadsTheVersionItsLayerShowsNow @S-A231-HAPPY-MAKE-LIVE', async () => {
        const { version, store, state } = page();
        const superseded = versionDoc({ state: 'superseded' });
        store.docs.set(VERSIONS(ID), superseded);
        store.docs.set(LAYER_PATH(String(superseded['layerId'])), layerDoc({ currentVersion: 'job-1994-b' }));
        store.docs.set(VERSIONS('job-1994-b'), versionDoc({ state: 'published' }));

        version.show(ID);

        await vi.waitFor(() => {
            expect(state()?.live?.state).toBe('published');
        });
        version.close();
        expect(state()).toBeNull();
    });

    it('stops both live comparison reads when the open version becomes published', async () => {
        const { version, store, state, denials } = page();
        const superseded = versionDoc({ state: 'superseded' });
        const layer = LAYER_PATH(String(superseded['layerId']));
        const current = VERSIONS('job-1994-b');
        store.docs.set(VERSIONS(ID), superseded);
        store.docs.set(layer, layerDoc({ currentVersion: 'job-1994-b' }));
        version.show(ID);

        await vi.waitFor(() => {
            expect(store.listeners(current)).toBe(1);
        });
        expect(state()?.live).toBeNull();
        store.fail(current, { kind: 'denied', code: 'permission-denied' });
        expect(denials.count).toBe(1);
        store.put(VERSIONS(ID), versionDoc({ state: 'published' }));

        expect(store.listeners(layer)).toBe(0);
        expect(store.listeners(current)).toBe(0);
        expect(state()?.live).toBeNull();
        version.close();
    });

    it('badPath_aVersionNotSupersededReadsNoLiveVersion @S-A231-BAD-TILES-GONE', () => {
        const { version, store, state } = page();
        const waiting = versionDoc();
        store.docs.set(VERSIONS(ID), waiting);
        store.docs.set(LAYER_PATH(String(waiting['layerId'])), layerDoc({ currentVersion: 'job-1994-b' }));
        store.docs.set(VERSIONS('job-1994-b'), versionDoc({ state: 'published' }));

        version.show(ID);

        expect(state()?.live).toBeNull();
    });

    it('badPath_aLayerShowingNoVersionReadsNone @S-A231-BAD-TILES-GONE', async () => {
        const { version, store, state } = page();
        const superseded = versionDoc({ state: 'superseded' });
        store.docs.set(VERSIONS(ID), superseded);
        store.docs.set(LAYER_PATH(String(superseded['layerId'])), layerDoc());
        await import('../../src/imagery/live-version.js');

        version.show(ID);
        await Promise.resolve();

        expect(state()?.live).toBeNull();
    });

    it('badPath_tilesGoneStaysOnTheCard @S-A231-BAD-TILES-GONE', async () => {
        const { version, store, callables, state } = page();
        store.docs.set(VERSIONS(ID), versionDoc({ state: 'superseded' }));
        callables.answer('imagery.makeLive' as never, () =>
            Promise.reject(failure('failed-precondition', 'apiError.imagery.liveTilesGone')),
        );
        version.show(ID);

        await expect(version.makeLive()).resolves.toBe(false);

        expect(state()?.refusal).toEqual({ key: 'apiError.imagery.liveTilesGone' });
        expect(state()?.acting).toBeNull();
    });
});
