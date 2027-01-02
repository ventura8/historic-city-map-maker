/**
 * `ops.tick`'s `rejected` step (`functions/src/ops/rejected.ts`, `docs/research/M13-roles.md` §2): a refused photo's original
 * goes `REJECTED_KEEP_DAYS` after the decision, a held picture nothing names at the same age, and whatever is in doubt stays.
 */
import {
    FIRESTORE_PATHS,
    REJECTED_KEEP_DAYS,
    STORAGE_PATHS,
    cityDocSchema,
    photoDocSchema,
    poiDocSchema,
    type PhotoDoc,
} from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { REJECTED_DELETES_MAX, sweepRejected } from '../../src/ops/rejected.js';
import { UpstreamError } from '../../src/ports/errors.js';
import { CITY_ID, cityDoc, photoDoc, poiDoc } from '../publish/city.js';
import { hoursBefore, opsDeps, type OpsTestDeps } from './fakes.js';

const NOW = '2026-10-12T02:15:00.000Z';
const YESTERDAY = new Date('2026-10-11T02:20:00.000Z');
const KEEP_HOURS = REJECTED_KEEP_DAYS * 24;
const BYTES = new Uint8Array([1]);
const SHA = 'a'.repeat(64);

const originalOf = (id: string) => STORAGE_PATHS.photoOriginal(CITY_ID, id, SHA, 'image/jpeg');
const heldOf = (id: string) => STORAGE_PATHS.reviewHeld(CITY_ID, id, SHA, 'web');
const daysOld = (hours: number) => ({ createdAt: new Date(Date.parse(NOW) - hours * 3_600_000) });

/** A photo with its original in the bucket, refused `REJECTED_KEEP_DAYS` ago unless `fields` says otherwise. */
async function refused(deps: OpsTestDeps, id: string, fields: Partial<PhotoDoc> = {}): Promise<void> {
    const original = { path: originalOf(id), contentType: 'image/jpeg' as const, bytes: 1, sha256: SHA };
    const decided = { published: false, image: undefined, reviewStatus: 'refused' as const, reviewedAt: hoursBefore(NOW, KEEP_HOURS) };
    await deps.documents.set(FIRESTORE_PATHS.photo(CITY_ID, id), photoDocSchema, photoDoc(id, { original, ...decided, ...fields }));
    deps.blobs.put('private', originalOf(id), BYTES);
}

async function world(): Promise<OpsTestDeps> {
    const deps = opsDeps(NOW);
    await deps.documents.set(FIRESTORE_PATHS.city(CITY_ID), cityDocSchema, cityDoc({ published: false }));
    return deps;
}

const sweep = (deps: OpsTestDeps, last: Date | undefined = YESTERDAY) => sweepRejected(deps, new Date(NOW), last);

describe('the rejected step', () => {
    it('happyPath_aRefusedOriginalGoesAfterItsTimeAndTheAnswerStays @S-A90-HAPPY-REJECTED-CLEANED', async () => {
        const deps = await world();
        await refused(deps, 'old');
        await sweep(deps);
        expect(deps.blobs.paths('private')).toEqual([]);
        expect(await deps.documents.get(FIRESTORE_PATHS.photo(CITY_ID, 'old'), photoDocSchema)).toMatchObject({
            reviewStatus: 'refused',
            original: { sha256: SHA },
        });
    });

    it('happyPath_heldPicturesNoPhotoNamesGoAtTheSameAge @S-A90-HAPPY-REJECTED-CLEANED', async () => {
        const deps = await world();
        deps.blobs.put('private', heldOf('deleted'), BYTES, daysOld(KEEP_HOURS));
        deps.blobs.put('private', heldOf('recent'), BYTES, daysOld(KEEP_HOURS - 1));
        deps.blobs.put('private', heldOf('undated'), BYTES);
        await sweep(deps);
        expect(deps.blobs.paths('private')).toEqual([heldOf('recent'), heldOf('undated')]);
    });

    it('badPath_whatIsNotPlainlyRefusedLongAgoIsKept @S-A90-BAD-REJECTED-IN-USE', async () => {
        const deps = await world();
        const image = { web: 'https://e.test/w.webp', thumb: 'https://e.test/t.webp', sha256: SHA, w: 1, h: 1 };
        await refused(deps, 'approved', { reviewStatus: 'approved' });
        await refused(deps, 'pending', {
            reviewStatus: 'pending',
            heldImage: { web: heldOf('pending'), thumb: heldOf('pending'), sha256: SHA, w: 1, h: 1 },
        });
        deps.blobs.put('private', heldOf('pending'), BYTES, daysOld(KEEP_HOURS * 2));
        await refused(deps, 'recent', { reviewedAt: hoursBefore(NOW, KEEP_HOURS - 1) });
        await refused(deps, 'shown', { image });
        await refused(deps, 'staff', { reviewStatus: undefined });
        await refused(deps, 'undated', { reviewedAt: undefined });
        const before = deps.blobs.paths('private');
        await sweep(deps);
        expect(deps.blobs.paths('private')).toEqual(before);
    });

    it('badPath_aRefusedPhotoAPlaceListsOrAnotherPhotoNamesIsKept @S-A90-BAD-REJECTED-IN-USE', async () => {
        const deps = await world();
        await refused(deps, 'listed');
        await refused(deps, 'shared');
        await refused(deps, 'other', {
            reviewStatus: 'approved',
            original: { path: originalOf('shared'), contentType: 'image/jpeg', bytes: 1, sha256: SHA },
        });
        await deps.documents.set(FIRESTORE_PATHS.poi(CITY_ID, 'place'), poiDocSchema, poiDoc({ photoIds: ['listed'] }));
        const before = deps.blobs.paths('private');
        await sweep(deps);
        expect(deps.blobs.paths('private')).toEqual(before);
    });

    it('badPath_aPlaceThatCannotBeReadKeepsEveryOriginal @S-A90-BAD-REJECTED-IN-USE', async () => {
        const deps = await world();
        await refused(deps, 'old');
        deps.documents.seed(FIRESTORE_PATHS.poi(CITY_ID, 'broken'), { title: 'not localized' });
        await sweep(deps);
        expect(deps.blobs.paths('private')).toEqual([originalOf('old')]);
    });

    it('badPath_aPhotoThatCannotBeReadKeepsEveryOriginalAndItsHeldPictures @S-A90-BAD-REJECTED-IN-USE', async () => {
        const deps = await world();
        await refused(deps, 'old');
        deps.documents.seed(FIRESTORE_PATHS.photo(CITY_ID, 'unread'), { title: 'not localized' });
        deps.blobs.put('private', heldOf('unread'), BYTES, daysOld(KEEP_HOURS));
        await sweep(deps);
        expect(deps.blobs.paths('private')).toEqual([originalOf('old'), heldOf('unread')]);
    });

    it('badPath_aFileThatCannotBeDeletedStopsNoOtherAndIsLogged @S-A90-BAD-REJECTED-FAILURE', async () => {
        const deps = await world();
        deps.blobs.put('private', heldOf('a'), BYTES, daysOld(KEEP_HOURS));
        deps.blobs.put('private', heldOf('b'), BYTES, daysOld(KEEP_HOURS));
        deps.blobs.recorder.failNext('delete', new UpstreamError('cloud-storage', 'unavailable'));
        await sweep(deps);
        expect(deps.blobs.paths('private')).toEqual([heldOf('a')]);
        expect(deps.recording.records).toContainEqual(
            expect.objectContaining({
                message: 'refused pictures cleaned up',
                data: expect.objectContaining({ cityId: CITY_ID, deleted: 1, failed: 1, photoIds: ['b'] }) as unknown,
            }),
        );
        expect(deps.recording.records.map(({ message }) => message)).toContain('refused picture not deleted, tried again the next night');
    });

    it('badPath_aCityThatFailsStopsNoOtherCityAndTheStepStillFails @S-A90-BAD-REJECTED-FAILURE', async () => {
        const deps = await world();
        const later = 'zalau';
        const held = STORAGE_PATHS.reviewHeld(later, 'gone', SHA, 'web');
        await deps.documents.set(FIRESTORE_PATHS.city(later), cityDocSchema, cityDoc({ published: false }));
        deps.blobs.put('private', heldOf('gone'), BYTES, daysOld(KEEP_HOURS));
        deps.blobs.put('private', held, BYTES, daysOld(KEEP_HOURS));
        deps.blobs.recorder.failNext('list', new UpstreamError('cloud-storage', 'unavailable'));
        await expect(sweep(deps)).rejects.toThrow(UpstreamError);
        expect(deps.blobs.paths('private')).toEqual([heldOf('gone')]);
        expect(deps.recording.records.map(({ message }) => message)).toContain('refused pictures of a city not cleaned up');
    });

    it('badPath_onlyOnceADayAndBoundedANight', async () => {
        const deps = await world();
        for (let index = 0; index <= REJECTED_DELETES_MAX; index += 1) {
            deps.blobs.put('private', heldOf(`gone-${String(index)}`), BYTES, daysOld(KEEP_HOURS));
        }
        await sweep(deps, new Date('2026-10-12T02:00:00.000Z'));
        expect(deps.blobs.paths('private')).toHaveLength(REJECTED_DELETES_MAX + 1);
        await sweep(deps);
        expect(deps.blobs.paths('private')).toHaveLength(1);
    });
});
