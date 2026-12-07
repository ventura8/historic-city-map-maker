/**
 * Another computer's profile (2026-12-07, `functions/src/worker/{wanted-profile,manage,claim}.ts`, `docs/research/M26-governor.md`
 * *Another computer's profile*): `worker.manage` `profile` keeps the wish on the worker's document; each claim of that worker answers
 * it until the worker says it handled that very wish (`profileSeen`), and a newer choice is never dropped by an older confirmation.
 */
import { describe, expect, it } from 'vitest';

import { fakeAdmins } from '../support/fakes.js';
import { failureOf } from '../admin/world.js';
import { claimFunction } from '../../src/worker/claim.js';
import { manageFunction } from '../../src/worker/manage.js';
import { CITY, NOW, OTHER_WORKER, WORKER, at, callAs, readWorker, seedWorker, workerWorld, type WorkerWorld } from './world.js';

const OWNER = 'u-admin';

function claim(world: WorkerWorld, extra: Readonly<Record<string, unknown>> = {}) {
    return callAs(world, claimFunction, { workerId: WORKER, ...extra });
}

function choose(world: WorkerWorld, profile: string, workerId = WORKER) {
    return callAs(world, manageFunction, { workerId, action: 'profile', profile });
}

describe("choosing another computer's profile", () => {
    it('happyPath_theChoiceIsKeptThenAnsweredUntilTheWorkerSaysItHandledIt @S-A141-HAPPY-REMOTE-PROFILE', async () => {
        const world = await workerWorld();
        await seedWorker(world, WORKER);

        await expect(choose(world, 'quiet')).resolves.toEqual({ changed: true });
        await expect(readWorker(world)).resolves.toMatchObject({ wantedProfile: { profile: 'quiet', at: at(NOW) } });

        // Every claim answers it (the heartbeat of an idle computer too) until the worker says it handled this very choice.
        const wish = { chosen: 'quiet', at: NOW };
        await expect(claim(world)).resolves.toMatchObject({ job: null, profile: wish });
        await expect(claim(world)).resolves.toMatchObject({ profile: wish });
        await expect(readWorker(world)).resolves.toHaveProperty('wantedProfile');

        const settled = await claim(world, { profileSeen: NOW });
        expect(settled).not.toHaveProperty('profile');
        await expect(readWorker(world)).resolves.not.toHaveProperty('wantedProfile');
    });

    it('happyPath_theLatestChoiceWinsAndAnOlderConfirmationNeverDropsIt @S-A141-HAPPY-REMOTE-PROFILE', async () => {
        const world = await workerWorld();
        await seedWorker(world, WORKER);
        await choose(world, 'quiet');
        const later = new Date(Date.parse(NOW) + 30_000).toISOString();
        world.deps.clock.set(later);

        await expect(choose(world, 'full')).resolves.toEqual({ changed: true });
        // The worker confirms the first choice: the second stays, and is answered.
        await expect(claim(world, { profileSeen: NOW })).resolves.toMatchObject({ profile: { chosen: 'full', at: later } });
        await expect(readWorker(world)).resolves.toMatchObject({ wantedProfile: { profile: 'full' } });
    });

    it('badPath_anUnknownOrDisconnectedComputerIsLeftAlone @S-A141-BAD-REMOTE-PROFILE', async () => {
        const world = await workerWorld();
        await seedWorker(world, WORKER, { revokedAt: at(NOW) });

        await expect(choose(world, 'full')).resolves.toEqual({ changed: false });
        await expect(choose(world, 'full', OTHER_WORKER)).resolves.toEqual({ changed: false });
        await expect(readWorker(world)).resolves.not.toHaveProperty('wantedProfile');
    });

    it('badPath_aProfileThatIsNotOneOfTheThreeIsRefused @S-A141-BAD-REMOTE-PROFILE', async () => {
        const world = await workerWorld();
        await seedWorker(world, WORKER);

        for (const profile of ['paused', 'turbo', '']) {
            await expect(choose(world, profile)).rejects.toMatchObject({ code: 'invalid-argument' });
        }
        await expect(readWorker(world)).resolves.not.toHaveProperty('wantedProfile');
    });

    it('badPath_aConfirmationOfAnotherTimeChangesNothing @S-A141-BAD-REMOTE-PROFILE', async () => {
        const world = await workerWorld();
        await seedWorker(world, WORKER);
        await choose(world, 'quiet');

        await expect(claim(world, { profileSeen: new Date(Date.parse(NOW) - 1000).toISOString() })).resolves.toMatchObject({
            profile: { chosen: 'quiet' },
        });
        await expect(readWorker(world)).resolves.toMatchObject({ wantedProfile: { profile: 'quiet' } });
    });

    it('badPath_anEditorIsRefusedWithThePlainMessageAndNothingIsWritten @S-A141-BAD-REMOTE-PROFILE', async () => {
        const world = await workerWorld();
        await seedWorker(world, WORKER);
        const asEditor = { ...world, deps: { ...world.deps, admins: fakeAdmins([OWNER], { cities: { [CITY]: 'editor' } }) } };

        await expect(failureOf(choose(asEditor, 'full'))).resolves.toMatchObject({ details: { code: 'apiError.city.notOwner' } });
        await expect(callAs(asEditor, manageFunction, { workerId: WORKER, action: 'pause' })).resolves.toEqual({ changed: true });
        await expect(readWorker(world)).resolves.not.toHaveProperty('wantedProfile');
    });
});
