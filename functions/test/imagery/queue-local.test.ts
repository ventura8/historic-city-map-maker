/**
 * M20 §23 (`docs/research/M20-import-local.md` §23): `imagery.queueLocalReplace` queues "replace layer `L` with the file at `P`"
 * for the city's workers: one server-owned item per layer and an audit entry in each layer's History, all or nothing.
 */
import {
    FIRESTORE_PATHS,
    historyEntryDocSchema,
    localImportDocSchema,
    workerDocSchema,
    type JobDoc,
    type LocalImportDoc,
    type WorkerDoc,
} from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { queueLocalReplaceFunction } from '../../src/imagery/queue-local.js';
import { failureOf } from '../admin/world.js';
import { adminCall } from '../publish/fakes.js';
import { fakeAdmins } from '../support/fakes.js';
import { ARCHIVE, archiveDoc, archiveVersion, seedArchive, seriesIdOf } from './archive-world.js';
import { CITY, NOW, at, readyWorld, seedJob, seedLayer, seedVersion, type ImageryWorld } from './world.js';

const PATH = '/home/owner/Downloads/plan-1911.tif';

function queue(world: ImageryWorld, items: readonly Record<string, unknown>[], deps = world.deps) {
    return queueLocalReplaceFunction(() => deps).run(adminCall({ cityId: CITY, items }));
}

async function items(world: ImageryWorld): Promise<LocalImportDoc[]> {
    const found = await world.deps.documents.query(FIRESTORE_PATHS.localImports(CITY), localImportDocSchema);
    return found.documents.map((item) => item.data);
}

async function audits(world: ImageryWorld, layerId: string) {
    const history = FIRESTORE_PATHS.history({ entity: 'layer', cityId: CITY, entityId: layerId });
    return (await world.deps.documents.query(history, historyEntryDocSchema)).documents.map((entry) => entry.data);
}

function running(layerId: string): JobDoc {
    return {
        type: 'archive-series',
        status: 'running',
        params: {},
        createdBy: 'u-admin',
        createdAt: at(NOW),
        layerId,
        versionId: 'rg-1',
        updatedBy: 'u-admin',
        updatedAt: at(NOW),
    };
}

async function queuedItem(world: ImageryWorld, layerId: string, state: LocalImportDoc['state']): Promise<void> {
    await world.deps.documents.set(FIRESTORE_PATHS.localImport(CITY, `li-old-${layerId}`), localImportDocSchema, {
        layerId,
        path: PATH,
        state,
        createdBy: 'u-admin',
        createdAt: at(NOW),
        updatedBy: 'u-admin',
        updatedAt: at(NOW),
    });
}

/** One of the city's computers, as `worker.hello` left it. */
async function seedComputer(world: ImageryWorld, id: string, overrides: Partial<WorkerDoc>): Promise<void> {
    await world.deps.documents.set(FIRESTORE_PATHS.worker(CITY, id), workerDocSchema, {
        uid: 'u-admin',
        version: '1.0.0',
        startedAt: at(NOW),
        lastSeenAt: at(NOW),
        state: 'idle',
        updatedBy: 'u-admin',
        updatedAt: at(NOW),
        ...overrides,
    });
}

describe('imagery.queueLocalReplace', () => {
    it('happyPath_eachLayerBecomesAQueuedItemWithItsAuditInTheLayersHistory @S-A236-HAPPY-QUEUE', async () => {
        const world = await readyWorld();
        await seedLayer(world, 'plan-1911');
        await seedLayer(world, 'plan-1895');
        await seedComputer(world, 'w-nuc', { host: 'Asus-NUC', name: 'NUC' });

        const answer = await queue(world, [
            { layerId: 'plan-1911', path: PATH, machine: 'nuc' },
            { layerId: 'plan-1895', path: '/home/owner/Downloads/harti.zip:Harti/1895/' },
        ]);

        expect(answer.items.map((item) => item.layerId)).toEqual(['plan-1911', 'plan-1895']);
        expect(answer.items[0]?.id).toMatch(/^li-[0-9a-z]+-plan-1911$/);
        expect(await items(world)).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ layerId: 'plan-1911', path: PATH, machine: 'Asus-NUC', state: 'queued', createdBy: 'u-admin' }),
                expect.objectContaining({ layerId: 'plan-1895', state: 'queued' }),
            ]),
        );
        expect((await items(world)).find((item) => item.layerId === 'plan-1895')).not.toHaveProperty('machine');
        const [audit] = await audits(world, 'plan-1911');
        expect(audit).toMatchObject({
            cityId: CITY,
            entity: 'layer',
            action: 'update',
            changedFields: [`localImport/${answer.items[0]?.id ?? ''}`],
            updatedBy: 'u-admin',
        });
        expect(audit?.previous).toHaveProperty('label');
    });

    it('happyPath_layersWhoseNamesStartAlikeQueueTogether @S-A236-HAPPY-QUEUE', async () => {
        const world = await readyWorld();
        const layers = ['planul-municipiului-bucuresti-1-15-000-2', 'planul-municipiului-bucuresti-i-isipeanu'];
        for (const layer of layers) {
            await seedLayer(world, layer);
        }

        const answer = await queue(
            world,
            layers.map((layerId) => ({ layerId, path: PATH })),
        );

        expect(new Set(answer.items.map((item) => item.id)).size).toBe(2);
        expect(new Set((await items(world)).map((item) => item.layerId))).toEqual(new Set(layers));
    });

    it('badPath_aMissingLayerOrOneWithAVersionWaitingQueuesNothing @S-A236-BAD-QUEUE-LAYER', async () => {
        const world = await readyWorld();
        await seedLayer(world, 'plan-1911');

        await expect(
            failureOf(
                queue(world, [
                    { layerId: 'plan-1911', path: PATH },
                    { layerId: 'gone', path: PATH },
                ]),
            ),
        ).resolves.toMatchObject({
            code: 'not-found',
        });
        await seedLayer(world, 'plan-1895', { pendingVersion: 'rg-other' });
        await expect(failureOf(queue(world, [{ layerId: 'plan-1895', path: PATH }]))).resolves.toMatchObject({
            details: { code: 'apiError.layers.busy' },
        });
        await seedJob(world, 'rg-running', running('plan-1911'));
        await expect(failureOf(queue(world, [{ layerId: 'plan-1911', path: PATH }]))).resolves.toMatchObject({
            details: { code: 'apiError.layers.busy' },
        });
        expect(await items(world)).toEqual([]);
        expect(await audits(world, 'plan-1911')).toEqual([]);
    });

    it('badPath_aLayerAlreadyQueuedOrNamedTwiceIsRefused @S-A236-BAD-QUEUE-TWICE', async () => {
        const world = await readyWorld();
        await seedLayer(world, 'plan-1911');
        await seedLayer(world, 'plan-1895');
        await queuedItem(world, 'plan-1911', 'reading');

        await expect(failureOf(queue(world, [{ layerId: 'plan-1911', path: PATH }]))).resolves.toMatchObject({
            details: { code: 'apiError.imagery.localQueued' },
        });
        await expect(
            failureOf(
                queue(world, [
                    { layerId: 'plan-1895', path: PATH },
                    { layerId: 'plan-1895', path: PATH },
                ]),
            ),
        ).resolves.toMatchObject({ code: 'invalid-argument' });
        expect(await items(world)).toHaveLength(1);
    });

    it('happyPath_aFailedOrWaitingItemNoLongerHoldsItsLayer', async () => {
        const world = await readyWorld();
        await seedLayer(world, 'plan-1911');
        await queuedItem(world, 'plan-1911', 'failed');

        await expect(queue(world, [{ layerId: 'plan-1911', path: PATH }])).resolves.toMatchObject({ items: [{ layerId: 'plan-1911' }] });
    });

    it('badPath_moreThanFiftyWaitingPerCityIsRefused @S-A236-BAD-QUEUE-FULL', async () => {
        const world = await readyWorld();
        await seedLayer(world, 'plan-1911');
        for (let n = 0; n < 50; n += 1) {
            await queuedItem(world, `layer-${String(n)}`, 'queued');
        }

        await expect(failureOf(queue(world, [{ layerId: 'plan-1911', path: PATH }]))).resolves.toMatchObject({
            details: { code: 'apiError.imagery.localQueueFull' },
        });
    });

    it('badPath_aControlCharacterInThePathOrAPathTooLongIsInvalid', async () => {
        const world = await readyWorld();
        await seedLayer(world, 'plan-1911');

        for (const path of ['/home/owner/a\u0000b.tif', `/${'a'.repeat(1100)}`, '']) {
            await expect(failureOf(queue(world, [{ layerId: 'plan-1911', path }]))).resolves.toMatchObject({ code: 'invalid-argument' });
        }
    });

    it.each<['moderator' | 'uploader']>([['moderator'], ['uploader']])('badPath_a%sCannotQueue', async (role) => {
        const world = await readyWorld();
        await seedLayer(world, 'plan-1911');
        const admins = fakeAdmins(['u-admin'], { projectRole: 'admin', cities: { [CITY]: role } });

        await expect(failureOf(queue(world, [{ layerId: 'plan-1911', path: PATH }], { ...world.deps, admins }))).resolves.toMatchObject({
            details: { code: 'apiError.city.notEditor' },
        });
        expect(await items(world)).toEqual([]);
    });
});

describe('imagery.queueLocalReplace, the named computer (2026-12-07)', () => {
    it('badPath_aComputerTheCityDoesNotHaveIsRefusedNamingTheKnownOnes @S-A236-BAD-QUEUE-COMPUTER', async () => {
        const world = await readyWorld();
        await seedLayer(world, 'plan-1911');
        await seedComputer(world, 'w-nuc', { host: 'Asus-NUC' });
        await seedComputer(world, 'w-old', { host: 'Old-PC', revokedAt: at(NOW) });
        await seedComputer(world, 'w-bare', {});

        await expect(failureOf(queue(world, [{ layerId: 'plan-1911', path: PATH, machine: 'Old-PC' }]))).resolves.toMatchObject({
            details: { code: 'apiError.imagery.localUnknownComputer', params: { computer: 'Old-PC', computers: 'Asus-NUC' } },
        });
        expect(await items(world)).toEqual([]);
    });

    it('badPath_noComputerAtAllIsSaidAsADash', async () => {
        const world = await readyWorld();
        await seedLayer(world, 'plan-1911');

        await expect(failureOf(queue(world, [{ layerId: 'plan-1911', path: PATH, machine: 'nuc' }]))).resolves.toMatchObject({
            details: { code: 'apiError.imagery.localUnknownComputer', params: { computer: 'nuc', computers: '-' } },
        });
    });
});

describe('imagery.queueLocalReplace, Add sheets', () => {
    it('binds additions to the selected live version and its archive computer', async () => {
        const world = await readyWorld();
        const layerId = 'plan-1911';
        const version = 'v-original';
        const add = { layerId, path: PATH, addSheets: version };
        await seedLayer(world, layerId, { currentVersion: version });
        await expect(failureOf(queue(world, [{ ...add, addSheets: 'v-older' }]))).resolves.toMatchObject({
            details: { code: 'apiError.layers.busy' },
        });
        await expect(failureOf(queue(world, [add]))).resolves.toMatchObject({ details: { code: 'apiError.imagery.archiveMissing' } });
        await seedVersion(world, version, archiveVersion({ layerId }));
        await expect(failureOf(queue(world, [add]))).resolves.toMatchObject({ details: { code: 'apiError.imagery.archiveMissing' } });
        const archive = archiveDoc(1);
        await seedArchive(world, archive);
        await queue(world, [add]);
        expect(await items(world)).toMatchObject([
            { originals: { archiveId: ARCHIVE, seriesId: seriesIdOf(1), workerId: archive.workerId } },
        ]);
    });
});
