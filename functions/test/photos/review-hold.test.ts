/**
 * M13 §2, §9: whose upload reaches the public bucket. What decides is who uploaded (the path's uid) and whether the item waits, read
 * when the trigger runs: a late upload of an uploader never replaces an approved picture, and a refused photo never gets an address.
 */
import {
    FIRESTORE_PATHS,
    STORAGE_PATHS,
    UPLOADS_PER_DAY,
    adminDocSchema,
    contributorDocSchema,
    photoDocSchema,
    timestampFromDate,
    type ContributorDoc,
    type PhotoDoc,
} from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { processPhotoUpload, type UploadOutcome } from '../../src/photos/upload.js';
import { contentDeps, type ContentDeps } from '../publish/fakes.js';
import { jpeg } from './images.js';
import { CITY, photo, seedPhoto } from './world.js';

const NOW = '2026-10-12T08:30:00.000Z';
const AT = timestampFromDate(new Date(NOW));
const IMAGE = {
    web: 'https://storage.googleapis.com/demo-hcm-public/photos/bucuresti/p1/aaaaaaaa/web.webp',
    thumb: 'https://storage.googleapis.com/demo-hcm-public/photos/bucuresti/p1/aaaaaaaa/thumb.webp',
    sha256: 'a'.repeat(64),
    w: 10,
    h: 10,
};

async function member(deps: ContentDeps, uid: string, role: 'moderator' | 'uploader' | 'editor'): Promise<void> {
    await deps.documents.set(FIRESTORE_PATHS.admin(uid), adminDocSchema, {
        role: 'admin',
        cities: { [CITY]: role },
        createdAt: AT,
        updatedBy: uid,
        updatedAt: AT,
    });
}

async function upload(deps: ContentDeps, uid: string, file = 'nonce-0001.jpg', bytes?: Uint8Array): Promise<UploadOutcome> {
    const content = bytes ?? (await jpeg(40, 30));
    const name = STORAGE_PATHS.photoUpload(CITY, uid, 'p1', file);
    deps.blobs.put('private', name, content, { contentType: 'image/jpeg' });
    return processPhotoUpload(deps, { name, size: String(content.length), metadata: {} });
}

async function world(fields: Partial<PhotoDoc>): Promise<ContentDeps> {
    const deps = contentDeps(NOW);
    await member(deps, 'u-up', 'uploader');
    await member(deps, 'u-mod', 'moderator');
    await seedPhoto(deps, 'p1', { createdBy: 'u-up', ...fields });
    return deps;
}

describe("whose upload goes public (M13 §2's hold)", () => {
    it('badPath_anUploadersLateUploadNeverReplacesAnApprovedPicture @S-A90-BAD-LATE-UPLOAD', async () => {
        const deps = await world({ reviewStatus: 'approved', published: true, processing: 'done', image: IMAGE });
        await expect(upload(deps, 'u-up')).resolves.toBe('failed');
        const stored = await photo(deps, 'p1');
        expect(stored?.image).toEqual(IMAGE);
        expect(stored?.published).toBe(true);
        expect(stored?.replacement?.error).toBe('apiError.review.alreadyDecided');
        expect(deps.blobs.paths('public')).toEqual([]);
        expect(deps.blobs.paths('private', 'uploads/')).toEqual([]);
    });

    it('badPath_anAccountNoLongerAReviewerIsTreatedAsAnUploader', async () => {
        const deps = await world({ reviewStatus: 'approved', published: true, processing: 'done', image: IMAGE });
        await expect(upload(deps, 'u-gone')).resolves.toBe('failed');
        expect((await photo(deps, 'p1'))?.image).toEqual(IMAGE);
    });

    it('happyPath_aReviewersUploadStillReplacesAnApprovedPicture', async () => {
        const deps = await world({ reviewStatus: 'approved', published: true, processing: 'done', image: IMAGE });
        await expect(upload(deps, 'u-mod')).resolves.toBe('done');
        const stored = await photo(deps, 'p1');
        expect(stored?.image?.web).not.toBe(IMAGE.web);
        expect(stored?.heldImage).toBeUndefined();
    });

    it.each(['u-up', 'u-mod'])('badPath_aRefusedPhotoNeverGetsAPublicAddress, upload by %s @S-A90-BAD-REFUSED-NO-ADDRESS', async (uid) => {
        const deps = await world({ reviewStatus: 'refused', processing: 'pending' });
        await expect(upload(deps, uid)).resolves.toBe('failed');
        const stored = await photo(deps, 'p1');
        expect(stored?.image).toBeUndefined();
        expect(stored?.heldImage).toBeUndefined();
        expect(stored).toMatchObject({ processing: 'failed', processingError: 'apiError.review.alreadyDecided', reviewStatus: 'refused' });
        expect(deps.blobs.paths('public')).toEqual([]);
    });

    it('happyPath_aPendingPhotoIsHeldWhoeverUploads', async () => {
        const deps = await world({ reviewStatus: 'pending' });
        await expect(upload(deps, 'u-mod')).resolves.toBe('done');
        const stored = await photo(deps, 'p1');
        expect(stored?.image).toBeUndefined();
        expect(stored?.heldImage?.web).toContain('review-held/');
        expect(deps.blobs.paths('public')).toEqual([]);
    });

    it('badPath_aPhotoDecidedWhileItsUploadRunsKeepsItsPublicPicture', async () => {
        const deps = await world({ reviewStatus: 'pending' });
        const webp = deps.images.webp.bind(deps.images);
        deps.images.webp = async (bytes, options) => {
            const path = FIRESTORE_PATHS.photo(CITY, 'p1');
            const current = await deps.documents.get(path, photoDocSchema);
            if (current?.reviewStatus === 'pending') {
                await deps.documents.set(path, photoDocSchema, { ...current, reviewStatus: 'approved', published: true, image: IMAGE });
            }
            return webp(bytes, options);
        };
        await expect(upload(deps, 'u-up')).resolves.toBe('failed');
        const stored = await photo(deps, 'p1');
        expect(stored?.image).toEqual(IMAGE);
        expect(stored?.heldImage).toBeUndefined();
        expect(deps.blobs.paths('private', 'review-held/')).toEqual([]);
    });

    it('badPath_aStalePendingUploadDropsItsUnusedHeldPicturesAndKeepsNewerOnes', async () => {
        const deps = await world({ reviewStatus: 'pending' });
        const first = await jpeg(40, 30);
        const second = await jpeg(60, 40);
        const webp = deps.images.webp.bind(deps.images);
        let newerOutcome: UploadOutcome | undefined;
        const slowImages = {
            ...deps.images,
            webp: async (bytes: Uint8Array, options: { readonly longEdge: number; readonly quality: number }) => {
                newerOutcome ??= await upload(deps, 'u-up', 'nonce-0002.jpg', second);
                return webp(bytes, options);
            },
        };

        await expect(upload({ ...deps, images: slowImages }, 'u-up', 'nonce-0001.jpg', first)).resolves.toBe('stale');
        expect(newerOutcome).toBe('done');
        const stored = await photo(deps, 'p1');
        expect(stored?.heldImage?.w).toBe(60);
        expect(deps.blobs.paths('private', 'review-held/')).toEqual([stored?.heldImage?.thumb, stored?.heldImage?.web]);
        expect(deps.blobs.paths('private', 'uploads/')).toEqual([]);
    });

    it('badPath_aStalePendingUploadOfTheSameBytesKeepsTheActiveHeldPictures', async () => {
        const deps = await world({ reviewStatus: 'pending' });
        const same = await jpeg(40, 30);
        const webp = deps.images.webp.bind(deps.images);
        let newerOutcome: UploadOutcome | undefined;
        const slowImages = {
            ...deps.images,
            webp: async (bytes: Uint8Array, options: { readonly longEdge: number; readonly quality: number }) => {
                newerOutcome ??= await upload(deps, 'u-up', 'nonce-0002.jpg', same);
                return webp(bytes, options);
            },
        };

        await expect(upload({ ...deps, images: slowImages }, 'u-up', 'nonce-0001.jpg', same)).resolves.toBe('stale');
        expect(newerOutcome).toBe('done');
        const stored = await photo(deps, 'p1');
        expect(deps.blobs.paths('private', 'review-held/')).toEqual([stored?.heldImage?.thumb, stored?.heldImage?.web]);
    });
});

describe("an uploader's daily limit (M13 §2)", () => {
    const COUNTER = FIRESTORE_PATHS.contributor(CITY, 'u-up');
    const used = async (deps: ContentDeps) => (await deps.documents.get(COUNTER, contributorDocSchema))?.uploads;

    async function spent(deps: ContentDeps, day: string, fields: Partial<ContributorDoc> = {}): Promise<void> {
        const uploads = { day, count: UPLOADS_PER_DAY };
        const stamp = { updatedBy: 'system:photos', updatedAt: AT };
        await deps.documents.set(COUNTER, contributorDocSchema, { day, count: 3, uploads, ...stamp, ...fields });
    }

    it('happyPath_eachFileCountsOnceForItsAccountAndCity @S-A90-HAPPY-DAILY-COUNT', async () => {
        const deps = await world({ reviewStatus: 'pending' });
        await expect(upload(deps, 'u-up')).resolves.toBe('done');
        expect(await used(deps)).toEqual({ day: '2026-10-12', count: 1 });
        // The same event again is the same file; another file is another one, into the same photo too.
        await expect(upload(deps, 'u-up')).resolves.toBe('done');
        expect(await used(deps)).toEqual({ day: '2026-10-12', count: 1 });
        await expect(upload(deps, 'u-up', 'nonce-0002.jpg', await jpeg(60, 40))).resolves.toBe('done');
        expect(await used(deps)).toEqual({ day: '2026-10-12', count: 2 });
    });

    it('happyPath_aNewDayStartsAgainAndKeepsTheSuggestionsAndTheBlock @S-A90-HAPPY-DAILY-COUNT', async () => {
        const deps = await world({ reviewStatus: 'pending' });
        await spent(deps, '2026-10-11', { blocked: true });
        await expect(upload(deps, 'u-up')).resolves.toBe('done');
        expect(await deps.documents.get(COUNTER, contributorDocSchema)).toMatchObject({
            day: '2026-10-11',
            count: 3,
            blocked: true,
            uploads: { day: '2026-10-12', count: 1 },
        });
    });

    it('happyPath_aReviewersFileIsNotCounted', async () => {
        const deps = await world({ reviewStatus: 'pending' });
        await expect(upload(deps, 'u-mod')).resolves.toBe('done');
        expect(await deps.documents.get(FIRESTORE_PATHS.contributor(CITY, 'u-mod'), contributorDocSchema)).toBeUndefined();
    });

    it('badPath_overTheLimitTheFileIsDeletedAndThePhotoSaysWhy @S-A90-BAD-DAILY-LIMIT', async () => {
        const deps = await world({ reviewStatus: 'pending' });
        await spent(deps, '2026-10-12');
        await expect(upload(deps, 'u-up')).resolves.toBe('failed');
        expect(await photo(deps, 'p1')).toMatchObject({ processing: 'failed', processingError: 'apiError.photo.dailyLimit' });
        expect(deps.blobs.paths('private')).toEqual([]);
        expect(await used(deps)).toEqual({ day: '2026-10-12', count: UPLOADS_PER_DAY });
    });

    it('badPath_aReplacementOverTheLimitLeavesTheWaitingPictureReviewable @S-A90-BAD-DAILY-LIMIT', async () => {
        const deps = await world({ reviewStatus: 'pending' });
        await upload(deps, 'u-up');
        const before = await photo(deps, 'p1');
        await spent(deps, '2026-10-12');
        await expect(upload(deps, 'u-up', 'nonce-0002.jpg', await jpeg(60, 40))).resolves.toBe('failed');
        const after = await photo(deps, 'p1');
        expect(after).toMatchObject({ processing: 'done', replacement: { error: 'apiError.photo.dailyLimit' } });
        expect(after?.heldImage).toEqual(before?.heldImage);
    });
});
