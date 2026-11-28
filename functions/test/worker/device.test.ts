import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { approveDeviceFunction, deviceFunction } from '../../src/worker/device.js';
import { revokeFunction } from '../../src/worker/revoke.js';
import { fakeAdmins } from '../support/fakes.js';
import { helloFunction } from '../../src/worker/hello.js';
import { failureOf } from '../admin/world.js';
import { CITY, NOW, OTHER_WORKER, WORKER, callAs, readWorker, workerWorld, type WorkerWorld } from './world.js';

async function opened(world: WorkerWorld, fixture = 'primary') {
    const proof = createHash('sha256').update(fixture).digest('hex');
    const poll = () => callAs(world, deviceFunction, { deviceCredential: proof, workerId: WORKER, version: '1.0.0' });
    const { code } = await poll();
    if (!code) {
        throw new Error('worker did not receive a display code');
    }
    return { proof, code, poll, approve: (value = code) => callAs(world, approveDeviceFunction, { code: value }) };
}

async function missAttempts(device: Awaited<ReturnType<typeof opened>>, count: number) {
    const wrong = device.code.slice(0, -1) + (device.code.endsWith('0') ? '1' : '0');
    for (let index = 0; index < count; index += 1) {
        await expect(device.approve(wrong)).rejects.toThrow();
    }
}

describe('owner-approved device grants', () => {
    it('binds once to the approving owner, city and worker', async () => {
        const world = await workerWorld();
        const device = await opened(world);
        await expect(device.approve()).resolves.toEqual({ approved: true });
        await expect(device.approve()).rejects.toThrow();
        await expect(device.poll()).resolves.toEqual({ state: 'ready' });
        expect((await readWorker(world))?.uid).toBe('u-admin');
        const hello = (cityId: string, workerId: string) =>
            callAs(world, helloFunction, { deviceCredential: device.proof, payload: { cityId, workerId, version: '1.0.0' } });
        await expect(hello(CITY, WORKER)).resolves.toHaveProperty('pollSeconds');
        await expect(hello(CITY, OTHER_WORKER)).rejects.toThrow();
        await expect(hello('bacau', WORKER)).rejects.toThrow();
        await callAs(world, revokeFunction, { workerId: WORKER });
        await expect(hello(CITY, WORKER)).rejects.toThrow();
        await expect(device.poll()).rejects.toThrow();
        await expect(device.approve()).rejects.toThrow();
    });

    it('requires a city owner even when an editor knows the whole code', async () => {
        const world = await workerWorld();
        const { code, poll } = await opened(world);
        const admins = fakeAdmins(['u-admin'], { cities: { [CITY]: 'editor' } });
        const editor = { ...world, deps: { ...world.deps, admins } };
        await expect(failureOf(callAs(editor, approveDeviceFunction, { code }))).resolves.toMatchObject({
            details: { code: 'apiError.city.notOwner' },
        });
        await expect(poll()).resolves.toEqual({ state: 'waiting', code });
    });

    it('accepts the correct code after four unsuccessful attempts', async () => {
        const device = await opened(await workerWorld());
        await missAttempts(device, 4);
        await expect(device.approve()).resolves.toEqual({ approved: true });
        await expect(device.poll()).resolves.toEqual({ state: 'ready' });
    });

    it('closes the code after five unsuccessful attempts', async () => {
        const device = await opened(await workerWorld());
        await missAttempts(device, 5);
        await expect(device.approve()).rejects.toThrow();
        await expect(device.poll()).resolves.toEqual({ state: 'expired' });
    });

    it('expires both the displayed code and an unconsumed approval at ten minutes', async () => {
        const world = await workerWorld();
        const pending = await opened(world);
        const approved = await opened(world, 'second');
        await approved.approve();
        world.deps.clock.set(new Date(Date.parse(NOW) + 600_000).toISOString());
        await expect(failureOf(pending.approve())).resolves.toMatchObject({ details: { code: 'apiError.worker.pairCode' } });
        await expect(approved.poll()).resolves.toEqual({ state: 'expired' });
    });
});
