/**
 * `setup.saveGeodes` (M32, `docs/research/M32-spot.md` §3): the owner's CNES key goes to Secret Manager only; the status says when, never
 * what, and a Secret Manager that refuses stores nothing.
 */
import { GEODES_KEYS } from '@hcm/test-support/fakes';
import { describe, expect, it } from 'vitest';

import { saveGeodes } from '../../src/setup/save-geodes.js';
import { toSetupStatusView } from '../../src/setup/view.js';
import { ADMIN, NOW, createWorld, rejection } from './world.js';

const SAVED_AT = new Date(NOW).toISOString();

describe('setup.saveGeodes', () => {
    it('happyPath_theKeyIsKeptInSecretManagerAndTheStatusSaysWhen @S-A244-HAPPY-KEY', async () => {
        const world = createWorld();

        const response = await saveGeodes(world.deps, ADMIN, { apiKey: GEODES_KEYS.approved });

        expect(response.status.geodes).toEqual({ savedAt: SAVED_AT });
        expect(world.upstream.secretValue('geodes-api-key')).toBe(GEODES_KEYS.approved);
        expect(world.status()).toMatchObject({ secretsRev: 1, updatedBy: ADMIN.uid });
        expect(JSON.stringify([world.status(), response]) + world.logged()).not.toContain(GEODES_KEYS.approved);
    });

    it('badPath_aRefusingSecretManagerLeavesTheStatusAlone @S-A244-BAD-KEY-SAVE', async () => {
        const world = createWorld();
        world.upstream.fail('secret-manager', 'forbidden');

        expect(await rejection(saveGeodes(world.deps, ADMIN, { apiKey: GEODES_KEYS.approved }))).toBeDefined();
        expect(world.status()?.geodes).toBeUndefined();
    });

    it('badPath_aRecordThatIsNoDateShowsNoKey', () => {
        expect(toSetupStatusView({ geodes: { savedAt: 'yesterday' } }, new Date(NOW))).not.toHaveProperty('geodes');
    });
});
