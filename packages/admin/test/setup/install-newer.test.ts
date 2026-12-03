// A server recorded newer than this admin (lesson 864 of 2026-12-03): Update the map and Check again look at it again.
import { describe, expect, it } from 'vitest';

import type { TargetObservation } from '../../src/install/ports.js';
import { createSetupContext, createSetupStore } from '../../src/setup/context.js';
import { createInstallCards } from '../../src/setup/install.js';
import { initialSetupState, withStep } from '../../src/setup/state.js';
import { ADMIN_RELEASE, createHarness, flush } from './harness.js';

function observed(changes: Partial<TargetObservation> = {}): TargetObservation {
    return { installed: { complete: false, release: null }, build: null, progress: null, blocker: null, ...changes };
}

function setup() {
    const harness = createHarness();
    const base = (['signIn', 'billing', 'provision'] as const).reduce(
        (state, id) => withStep(state, id, { state: 'ok' }),
        initialSetupState(harness.host, 'normal'),
    );
    const ctx = createSetupContext(harness.deps, createSetupStore(base));
    const cards = createInstallCards(ctx, () => Promise.resolve());
    return { harness, ctx, cards };
}

describe('a server recorded newer than this admin (2026-12-03: functions built without their commit)', () => {
    const NEWER = { state: 'newerInstalled' as const, recorded: true, installedRelease: '9.0.0', checkedAt: '2026-12-02T23:51:38.000Z' };
    const PIPELINE_BEHIND = {
        state: 'updateAvailable' as const,
        recorded: true,
        installedRelease: '0.9.0',
        checkedAt: '2026-12-02T23:51:38.000Z',
    };

    function recorded(ctx: ReturnType<typeof setup>['ctx']): void {
        ctx.update((state) => ({
            ...state,
            install: {
                ...state.install,
                server: { ...state.install.server, ...NEWER },
                pipeline: { ...state.install.pipeline, ...PIPELINE_BEHIND },
            },
        }));
    }

    it('happyPath_updateTheMapLooksAtTheServerAgain_andUpdatesThePipelineOnceTheServerIsThisAdmins @S-A55-HAPPY-RECHECK-NEWER', async () => {
        const { harness, ctx, cards } = setup();
        recorded(ctx);
        harness.google.grant('cloudPlatform');
        harness.installer.observe.mockImplementation((target) =>
            Promise.resolve(observed({ installed: { complete: true, release: target === 'pipeline' ? '0.9.0' : ADMIN_RELEASE } })),
        );

        await cards.updateMap('pipeline');
        await flush();

        expect(ctx.state().install.server).toMatchObject({ state: 'installed', recorded: false });
        expect(harness.installer.submit.mock.calls.map(([target]) => target)).toEqual(['pipeline']);
        cards.dispose();
    });

    it('badPath_aServerStillNewerAfterTheLookStaysNewer_andNothingIsSubmitted @S-A55-BAD-RECHECK-NEWER', async () => {
        const { harness, ctx, cards } = setup();
        recorded(ctx);
        harness.google.grant('cloudPlatform');
        harness.installer.observe.mockImplementation((target) =>
            Promise.resolve(observed({ installed: { complete: true, release: target === 'server' ? '9.0.0' : ADMIN_RELEASE } })),
        );

        await cards.recheck('server');
        await flush();

        expect(ctx.state().install.server).toMatchObject({ state: 'newerInstalled', recorded: false });
        expect(harness.installer.submit).not.toHaveBeenCalled();
        cards.dispose();
    });
});
