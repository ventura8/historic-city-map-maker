import { createHash } from 'node:crypto';

import { FIRESTORE_PATHS, cityIdSchema, workerPairingDocSchema, type WorkerPairingDoc } from '@hcm/shared';

import type { VerifiedCaller } from '../api/access.js';
import { ApiError } from '../api/api-error.js';
import type { AdminDirectory } from '../ports/admin-directory.js';
import type { DocumentReader } from '../ports/documents.js';

export function deviceId(proof: string): string {
    return createHash('sha256').update('worker-device-v1:').update(proof).digest('hex').slice(0, 40);
}

interface DeviceDeps {
    readonly documents?: DocumentReader;
    readonly admins: AdminDirectory;
}

function boundTo(grant: WorkerPairingDoc | undefined, worker: unknown): grant is WorkerPairingDoc {
    return grant?.deviceWorker !== undefined && grant.deviceWorker === worker && grant.revokedAt === undefined;
}

function validProof(value: unknown): value is string {
    return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
}

/** Only worker-token callables use this path. Every call checks the original city, computer, owner and revocation. */
export async function deviceCaller(deps: DeviceDeps, data: Record<string, unknown>, proof: unknown): Promise<VerifiedCaller> {
    const city = cityIdSchema.safeParse(data['cityId']);
    if (!city.success || !validProof(proof)) {
        throw new ApiError('apiError.worker.refused');
    }
    const pair = deviceId(proof);
    const grant = await deps.documents?.get(FIRESTORE_PATHS.pairing(city.data, pair), workerPairingDocSchema);
    if (!boundTo(grant, data['workerId'])) {
        throw new ApiError('apiError.worker.revoked');
    }
    const membership = await requireDeviceOwner(deps.admins, grant.uid, city.data);
    return { uid: grant.uid, email: undefined, claim: false, worker: { city: city.data, pair }, membership };
}

export async function requireDeviceOwner(admins: AdminDirectory, uid: string, city: string) {
    const membership = await admins.membership(uid);
    if (membership?.roleIn(city) !== 'owner') {
        throw new ApiError('apiError.worker.revoked');
    }
    return membership;
}
