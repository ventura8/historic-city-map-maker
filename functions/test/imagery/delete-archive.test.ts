/**
 * `imagery.deleteArchive` (`functions/src/imagery/delete-archive.ts`; the owner's request of 2026-12-03; S-A120-*-DELETE-ARCHIVE): a
 * scanned archive never imported goes with its sample of skipped files; one with an imported series, a job or a version is refused
 * and nothing is touched; a moderator or an uploader may not delete it.
 */
import { FIRESTORE_PATHS, archiveIssueSchema } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { deleteArchiveFunction } from '../../src/imagery/delete-archive.js';
import { failureOf } from '../admin/world.js';
import { adminCall } from '../publish/fakes.js';
import { fakeAdmins } from '../support/fakes.js';
import { ARCHIVE, archiveDoc, archiveVersion, readArchive, seedArchive, seriesIdOf } from './archive-world.js';
import { CITY, NOW, at, readyWorld, seedVersion, type ImageryWorld } from './world.js';

const ISSUE = FIRESTORE_PATHS.archiveIssues(CITY, ARCHIVE);

function remove(world: ImageryWorld, deps = world.deps) {
    return deleteArchiveFunction(() => deps).run(adminCall({ cityId: CITY, archiveId: ARCHIVE }));
}

async function scanned(overrides: Parameters<typeof archiveDoc>[1] = {}): Promise<ImageryWorld> {
    const world = await readyWorld();
    await seedArchive(world, archiveDoc(2, overrides));
    await world.deps.documents.set(`${ISSUE}/0`, archiveIssueSchema, { path: 'harti/Thumbs.db', reason: 'not-a-map' });
    return world;
}

async function issues(world: ImageryWorld): Promise<number> {
    return (await world.deps.documents.query(ISSUE, archiveIssueSchema)).documents.length;
}

describe('imagery.deleteArchive', () => {
    it('happyPath_aScannedArchiveNeverImportedGoesWithItsIssues @S-A120-HAPPY-DELETE-ARCHIVE', async () => {
        const world = await scanned();

        await expect(remove(world)).resolves.toEqual({ archiveId: ARCHIVE });
        await expect(readArchive(world)).resolves.toBeUndefined();
        await expect(issues(world)).resolves.toBe(0);
    });

    it.each([
        ['anImportedSeries', { jobs: { [seriesIdOf(0)]: 'ar-0' } }],
        ['anImportStamp', { importedBy: 'u-admin', importedAt: at(NOW) }],
    ])('badPath_%sKeepsTheArchive @S-A120-BAD-DELETE-ARCHIVE-IN-USE', async (_, overrides) => {
        const world = await scanned(overrides);

        await expect(failureOf(remove(world))).resolves.toMatchObject({
            code: 'failed-precondition',
            details: { code: 'apiError.imagery.archiveInUse' },
        });
        await expect(readArchive(world)).resolves.toBeDefined();
        await expect(issues(world)).resolves.toBe(1);
    });

    it('badPath_aVersionOfTheArchiveKeepsIt @S-A120-BAD-DELETE-ARCHIVE-IN-USE', async () => {
        const world = await scanned();
        await seedVersion(world, 'ar-1', archiveVersion());

        await expect(failureOf(remove(world))).resolves.toMatchObject({ details: { code: 'apiError.imagery.archiveInUse' } });
        await expect(readArchive(world)).resolves.toBeDefined();
    });

    it('badPath_aGoneArchiveIsNotFound', async () => {
        const world = await readyWorld();

        await expect(failureOf(remove(world))).resolves.toMatchObject({ details: { code: 'apiError.notFound' } });
    });

    it.each<['moderator' | 'uploader']>([['moderator'], ['uploader']])('badPath_a%sCannotDelete', async (role) => {
        const world = await scanned();
        const admins = fakeAdmins(['u-admin'], { projectRole: 'admin', cities: { [CITY]: role } });

        await expect(failureOf(remove(world, { ...world.deps, admins }))).resolves.toMatchObject({
            details: { code: 'apiError.city.notEditor' },
        });
        await expect(readArchive(world)).resolves.toBeDefined();
    });
});
