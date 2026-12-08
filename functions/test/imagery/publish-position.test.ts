import { describe, expect, it } from 'vitest';

import { approveFunction } from '../../src/imagery/approve.js';
import { failureOf } from '../admin/world.js';
import { adminCall } from '../publish/fakes.js';
import { fakeAdmins } from '../support/fakes.js';
import { CITY, goldenOutput, readVersion, readyWorld, renderedVersion, seedVersion } from './world.js';

const versionId = 'misplaced-plan';
const request = { cityId: CITY, versionId };

async function misplaced() {
    const world = await readyWorld();
    const bounds = { west: 26.09, east: 26.11, south: 44.71, north: 44.73 };
    await seedVersion(world, versionId, renderedVersion({ output: { ...goldenOutput(), bounds } }));
    return world;
}

describe('approval of a plan 30 km north of the city centre', () => {
    it('requires an explicit owner choice @S-A17-BAD-PUBLISH-POSITION', async () => {
        const world = await misplaced();
        const owner = approveFunction(() => world.deps);
        expect(await failureOf(owner.run(adminCall(request)))).toMatchObject({
            details: { code: 'apiError.imagery.outsideCity', params: { km: '30' } },
        });
        const admins = fakeAdmins(['u-admin'], { projectRole: 'admin', cities: { [CITY]: 'editor' } });
        const editor = approveFunction(() => ({ ...world.deps, admins }));
        expect(await failureOf(editor.run(adminCall({ ...request, acceptOutside: true })))).toMatchObject({
            details: { code: 'apiError.city.notOwner' },
        });
        expect((await readVersion(world, versionId))?.state).toBe('awaiting_approval');
        expect(world.deps.tasks.queued).toEqual([]);
    });

    it('queues publication after the owner confirms @S-A17-HAPPY-PUBLISH-POSITION', async () => {
        const world = await misplaced();
        await expect(approveFunction(() => world.deps).run(adminCall({ ...request, acceptOutside: true }))).resolves.toMatchObject({
            state: 'approved',
        });
        expect(world.deps.tasks.queued).toHaveLength(1);
    });
});
