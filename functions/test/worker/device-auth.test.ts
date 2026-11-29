// A worker's device credential (`worker/device-auth.ts`): the city and the proof are checked first, then the grant bound to
// that computer, then that the owner who approved it still owns the city.
import { FIRESTORE_PATHS } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import type { DocumentReader } from '../../src/ports/documents.js';
import { deviceCaller, deviceId } from '../../src/worker/device-auth.js';
import { fakeAdmins } from '../support/fakes.js';

const CITY = 'bucharest';
const WORKER = 'w-0123456789abcdef';
const PROOF = 'a'.repeat(64);
const STAMP = { seconds: 1_760_000_000, nanoseconds: 0 };

function documents(grant: Record<string, unknown> | undefined): DocumentReader {
    const stored = new Map<string, unknown>();
    if (grant !== undefined) {
        stored.set(FIRESTORE_PATHS.pairing(CITY, deviceId(PROOF)), grant);
    }
    return { get: <T>(path: string) => Promise.resolve(stored.get(path) as T | undefined) };
}

const BOUND = { uid: 'u-owner', deviceWorker: WORKER, expiresAt: STAMP, updatedBy: 'u-owner', updatedAt: STAMP };

describe('deviceCaller', () => {
    it('happyPath_aBoundGrantOfTheCitysOwnerIsThatOwnerForThisComputer', async () => {
        const caller = await deviceCaller(
            { documents: documents(BOUND), admins: fakeAdmins(['u-owner']) },
            { cityId: CITY, workerId: WORKER },
            PROOF,
        );

        expect(caller).toMatchObject({ uid: 'u-owner', claim: false, worker: { city: CITY, pair: deviceId(PROOF) } });
    });

    it.each([
        ['an invalid city', { cityId: 'Not A City!', workerId: WORKER }, PROOF],
        ['a proof that is not a digest', { cityId: CITY, workerId: WORKER }, 'short'],
        ['no proof', { cityId: CITY, workerId: WORKER }, undefined],
    ])('badPath_%s_isRefused', async (_case, data, proof) => {
        const deps = { documents: documents(BOUND), admins: fakeAdmins(['u-owner']) };

        await expect(deviceCaller(deps, data, proof)).rejects.toMatchObject({ code: 'apiError.worker.refused' });
    });

    it.each([
        ['no grant', undefined, fakeAdmins(['u-owner'])],
        ['a revoked grant', { ...BOUND, revokedAt: STAMP }, fakeAdmins(['u-owner'])],
        ['an owner who is now an editor', BOUND, fakeAdmins(['u-owner'], { cities: { [CITY]: 'editor' } })],
        ['an owner who is no longer an admin', BOUND, fakeAdmins([])],
    ])('badPath_%s_isRevoked', async (_case, grant, admins) => {
        const call = deviceCaller({ documents: documents(grant), admins }, { cityId: CITY, workerId: WORKER }, PROOF);

        await expect(call).rejects.toMatchObject({ code: 'apiError.worker.revoked' });
    });

    it('badPath_withoutADocumentReaderNoGrantIsFound', async () => {
        const call = deviceCaller({ admins: fakeAdmins(['u-owner']) }, { cityId: CITY, workerId: WORKER }, PROOF);

        await expect(call).rejects.toMatchObject({ code: 'apiError.worker.revoked' });
    });
});
