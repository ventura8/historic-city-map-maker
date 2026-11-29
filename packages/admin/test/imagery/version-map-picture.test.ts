/**
 * Keep as a map picture (A120, 2026-11-29): the version page's action calls `imagery.keepMapPicture`, says so and opens the new
 * Photos draft; a refusal stays on the version with its reason.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { VersionPage, type VersionPageState } from '../../src/imagery/version.js';
import { failure } from '../app/fakes.js';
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

describe('the version page: keep as a map picture', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('happyPath_aParkedArchiveScanBecomesAPhotoDraftAndOpensIt @S-A120-HAPPY-MAP-PICTURE-BUTTON', async () => {
        const { version, store, callables, notices } = page();
        store.docs.set(VERSIONS(ID), versionDoc());
        answer(callables, 'imagery.keepMapPicture', () => ({ photoId: 'map-plan-1842' }));
        const place = { hash: '' };
        vi.stubGlobal('location', place);
        version.show(ID);

        await expect(version.keepMapPicture()).resolves.toBe(true);

        expect(callsOf(callables, 'imagery.keepMapPicture')).toEqual([{ cityId: 'bucharest', versionId: ID }]);
        expect(notices.map((notice) => notice.key)).toEqual(['adminContent.imagery.pictureSaved']);
        expect(place.hash).toBe('#/photos/map-plan-1842');
    });

    it('badPath_aRefusedConversionStaysOnTheVersion @S-A120-BAD-MAP-PICTURE-BUTTON', async () => {
        const { version, store, callables, state } = page();
        store.docs.set(VERSIONS(ID), versionDoc());
        answer(callables, 'imagery.keepMapPicture', () =>
            Promise.reject(failure('failed-precondition', 'apiError.imagery.rightsUnconfirmed')),
        );
        const place = { hash: '' };
        vi.stubGlobal('location', place);
        version.show(ID);

        await expect(version.keepMapPicture()).resolves.toBe(false);

        expect(state()?.refusal).toEqual({ key: 'apiError.imagery.rightsUnconfirmed' });
        expect(place.hash).toBe('');
    });
});
