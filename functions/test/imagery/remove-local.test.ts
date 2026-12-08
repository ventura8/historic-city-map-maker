/**
 * `imagery.removeLocalReplace` (live report of 2026-12-07): a replacement that still waits for its computer, or failed, is removed so
 * its layer can be queued again; one a computer reads is refused.
 */
import { FIRESTORE_PATHS, localImportDocSchema, type LocalImportDoc } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { queueLocalReplaceFunction } from '../../src/imagery/queue-local.js';
import { removeLocalReplaceFunction } from '../../src/imagery/remove-local.js';
import { failureOf } from '../admin/world.js';
import { adminCall } from '../publish/fakes.js';
import { fakeAdmins } from '../support/fakes.js';
import { CITY, NOW, at, readyWorld, seedLayer, type ImageryWorld } from './world.js';

const PATH = '/home/owner/Downloads/plan-1911.tif';
const ITEM = 'li-old-plan-1911';

function remove(world: ImageryWorld, itemId: string, deps = world.deps) {
    return removeLocalReplaceFunction(() => deps).run(adminCall({ cityId: CITY, itemId }));
}

async function seedItem(world: ImageryWorld, state: LocalImportDoc['state'], machine: string | undefined = 'nuc'): Promise<void> {
    await world.deps.documents.set(FIRESTORE_PATHS.localImport(CITY, ITEM), localImportDocSchema, {
        layerId: 'plan-1911',
        path: PATH,
        ...(machine === undefined ? {} : { machine }),
        state,
        createdBy: 'u-admin',
        createdAt: at(NOW),
        updatedBy: 'u-admin',
        updatedAt: at(NOW),
    });
}

function itemOf(world: ImageryWorld) {
    return world.deps.documents.get(FIRESTORE_PATHS.localImport(CITY, ITEM), localImportDocSchema);
}

describe('imagery.removeLocalReplace', () => {
    it('happyPath_aWaitingItemIsRemovedAndItsLayerQueuesAgain @S-A236-HAPPY-REMOVE', async () => {
        const world = await readyWorld();
        await seedLayer(world, 'plan-1911');
        await seedItem(world, 'queued');

        await expect(remove(world, ITEM)).resolves.toEqual({ itemId: ITEM });

        expect(await itemOf(world)).toBeUndefined();
        const queued = queueLocalReplaceFunction(() => world.deps).run(
            adminCall({ cityId: CITY, items: [{ layerId: 'plan-1911', path: PATH }] }),
        );
        await expect(queued).resolves.toMatchObject({ items: [{ layerId: 'plan-1911' }] });
    });

    it.each([['nuc'], [undefined]])('happyPath_aFailedItemOn%sIsRemovedToo', async (machine) => {
        const world = await readyWorld();
        await seedItem(world, 'failed', machine);

        await expect(remove(world, ITEM)).resolves.toEqual({ itemId: ITEM });
        expect(await itemOf(world)).toBeUndefined();
    });

    it.each<[LocalImportDoc['state']]>([['reading'], ['scanned'], ['waiting']])(
        'badPath_anItem%sOnAComputerIsKept @S-A236-BAD-REMOVE-UNDERWAY',
        async (state) => {
            const world = await readyWorld();
            await seedItem(world, state);

            await expect(failureOf(remove(world, ITEM))).resolves.toMatchObject({
                details: { code: 'apiError.imagery.localUnderWay' },
            });
            expect(await itemOf(world)).toMatchObject({ state });
        },
    );

    it('badPath_aMissingItemIsNotFound', async () => {
        const world = await readyWorld();

        await expect(failureOf(remove(world, ITEM))).resolves.toMatchObject({ code: 'not-found' });
    });

    it('badPath_aModeratorCannotRemove', async () => {
        const world = await readyWorld();
        await seedItem(world, 'queued');
        const admins = fakeAdmins(['u-admin'], { projectRole: 'admin', cities: { [CITY]: 'moderator' } });

        await expect(failureOf(remove(world, ITEM, { ...world.deps, admins }))).resolves.toMatchObject({
            details: { code: 'apiError.city.notEditor' },
        });
        expect(await itemOf(world)).toMatchObject({ state: 'queued' });
    });
});
