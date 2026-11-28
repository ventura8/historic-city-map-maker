import { randomInt } from 'node:crypto';

import {
    FIRESTORE_PATHS,
    WORKER_PAIR_SECONDS,
    cityDocSchema,
    deviceGrantSchema,
    workerDocSchema,
    workerPairingDocSchema,
    type CallableRequest,
} from '@hcm/shared';

import type { VerifiedCaller } from '../api/access.js';
import { ApiError } from '../api/api-error.js';
import { defineCallable, type CallableDeps } from '../api/callable.js';
import type { DocumentTransaction } from '../ports/documents.js';
import type { Ports } from '../ports/index.js';
import { deviceId, requireDeviceOwner } from './device-auth.js';
import { at } from './holder.js';

type Deps = Pick<Ports, 'documents' | 'clock'> & CallableDeps;
type Grant = ReturnType<typeof deviceGrantSchema.parse>;
type Poll = CallableRequest<'worker.device'>;

function pathFor(city: string, prefix: string): string {
    return `cities/${city}/deviceGrants/${prefix.slice(0, 3)}`;
}

async function consume(tx: DocumentTransaction, req: Poll, grant: Grant & { owner: string }, now: Date) {
    const uid = grant.owner;
    const stamp = at(now);
    const workerPath = FIRESTORE_PATHS.worker(req.cityId, req.workerId);
    if (await tx.get(workerPath, workerDocSchema)) {
        throw new ApiError('apiError.worker.refused');
    }
    await tx.create(workerPath, workerDocSchema, {
        uid,
        pair: grant.pair,
        version: req.version,
        startedAt: stamp,
        lastSeenAt: stamp,
        state: 'idle',
        updatedAt: stamp,
        updatedBy: uid,
    });
    await tx.create(FIRESTORE_PATHS.pairing(req.cityId, grant.pair), workerPairingDocSchema, {
        uid,
        deviceWorker: grant.workerId,
        pairedAt: stamp,
        expiresAt: at(new Date(grant.expires)),
        updatedAt: stamp,
        updatedBy: uid,
    });
    await tx.delete(pathFor(req.cityId, grant.pair));
    return { state: 'ready' } as const;
}

/** Bound storage per existing city. A live slot is never overwritten by a colliding registration. */
async function register(tx: DocumentTransaction, req: Poll, pair: string, now: Date) {
    if (!(await tx.get(FIRESTORE_PATHS.city(req.cityId), cityDocSchema))) {
        throw new ApiError('apiError.worker.refused');
    }
    const expires = now.getTime() + WORKER_PAIR_SECONDS * 1000;
    const pin = String(randomInt(100_000)).padStart(5, '0');
    await tx.set(pathFor(req.cityId, pair), deviceGrantSchema, { pair, workerId: req.workerId, expires, pin, attempts: 0 });
    return { state: 'waiting', code: `${pair.slice(0, 6)}-${pin}` } as const;
}

function replaceable(grant: Grant, pair: string, now: Date): boolean {
    return grant.expires <= now.getTime() && grant.pair !== pair;
}

function matches(grant: Grant, req: Poll, pair: string, now: Date): boolean {
    return grant.pair === pair && grant.workerId === req.workerId && grant.expires > now.getTime();
}

async function pending(tx: DocumentTransaction, deps: Deps, req: Poll, pair: string) {
    const now = deps.clock.now();
    const path = pathFor(req.cityId, pair);
    const grant = await tx.get(path, deviceGrantSchema);
    if (!grant || replaceable(grant, pair, now)) {
        return register(tx, req, pair, now);
    }
    if (!matches(grant, req, pair, now)) {
        return { state: 'expired' } as const;
    }
    if (grant.owner !== undefined) {
        await requireDeviceOwner(deps.admins, grant.owner, req.cityId);
        return consume(tx, req, { ...grant, owner: grant.owner }, now);
    }
    return waiting(grant);
}

function waiting(grant: Grant) {
    return grant.attempts === 5
        ? ({ state: 'expired' } as const)
        : ({ state: 'waiting', code: `${grant.pair.slice(0, 6)}-${grant.pin}` } as const);
}

async function poll(deps: Deps, _caller: VerifiedCaller, req: Poll) {
    const pair = deviceId(req.deviceCredential);
    const path = FIRESTORE_PATHS.pairing(req.cityId, pair);
    return deps.documents.transaction(async (tx) => {
        const bound = await tx.get(path, workerPairingDocSchema);
        if (bound === undefined) {
            return pending(tx, deps, req, pair);
        }
        if (bound.deviceWorker !== req.workerId || bound.revokedAt !== undefined) {
            throw new ApiError('apiError.worker.revoked');
        }
        return { state: 'ready' } as const;
    });
}

function open(grant: Grant | undefined, prefix: string, now: Date): grant is Grant {
    if (!grant?.pair.startsWith(prefix)) {
        return false;
    }
    return grant.owner === undefined && grant.attempts < 5 && grant.expires > now.getTime();
}

async function approve(deps: Deps, caller: VerifiedCaller, req: CallableRequest<'worker.approveDevice'>) {
    const path = pathFor(req.cityId, req.code.slice(0, 6));
    const approved = await deps.documents.transaction(async (tx) => {
        const grant = await tx.get(path, deviceGrantSchema);
        if (!open(grant, req.code.slice(0, 6), deps.clock.now())) {
            return false;
        }
        const match = req.code.slice(7) === grant.pin;
        await tx.set(path, deviceGrantSchema, { ...grant, attempts: grant.attempts + 1, ...(match ? { owner: caller.uid } : {}) });
        return match;
    });
    if (!approved) {
        throw new ApiError('apiError.worker.pairCode');
    }
    return { approved: true } as const;
}

export const deviceFunction = (deps: () => Deps) => defineCallable('worker.device', poll, deps);
export const approveDeviceFunction = (deps: () => Deps) => defineCallable('worker.approveDevice', approve, deps);
