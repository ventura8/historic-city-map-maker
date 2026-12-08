/**
 * Update the map's held targets (`packages/admin/src/setup/install-held.ts`, lesson 894): kept in the tab's session storage for one
 * project and admin release, so a reload resumes them; another release starts with none.
 */
import { describe, expect, it } from 'vitest';

import { HeldInstallTargets } from '../../src/setup/install-held.js';
import type { SessionStore, SetupDeps } from '../../src/setup/ports.js';

function session(): SessionStore & { readonly saved: Map<string, string> } {
    const saved = new Map<string, string>();
    return {
        saved,
        get: (key) => saved.get(key) ?? null,
        set: (key, value) => {
            saved.set(key, value);
        },
        remove: (key) => {
            saved.delete(key);
        },
    };
}

function held(store: SessionStore, releaseTime: number | null, release = '1.0.0+abc1234'): HeldInstallTargets {
    return new HeldInstallTargets({ session: store, host: { projectId: 'demo-hcm', release, releaseTime } } as unknown as SetupDeps);
}

describe('HeldInstallTargets', () => {
    it('happyPath_aReloadKeepsTheTargetsOfAReleaseWithoutABuildTimeUntilEachFinishes', () => {
        const store = session();
        held(store, null).save(['site', 'pipeline']);

        const again = held(store, null);
        expect(again.targets).toEqual(['pipeline', 'site']);
        again.finished('pipeline');
        expect(held(store, null).targets).toEqual(['site']);
        again.finished('site');
        expect(store.saved.size).toBe(0);
    });

    it('badPath_anotherReleaseOrBuildTimeHoldsNothing', () => {
        const store = session();
        held(store, 1_765_000_000).save(['pipeline']);

        expect(held(store, 1_765_000_060).targets).toEqual([]);
        expect(held(store, 1_765_000_000, '1.0.0+fffffff').targets).toEqual([]);
        expect(held(store, 1_765_000_000).targets).toEqual(['pipeline']);
    });
});
