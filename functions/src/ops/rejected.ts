/**
 * `ops.tick`'s `rejected` step (`docs/research/M13-roles.md` §2, *What is kept, and for how long*), once a day with the
 * nightly work: `REJECTED_KEEP_DAYS` after a photo was refused its original goes, and so do held pictures of that age no
 * photo names (an uploader deleted or replaced the photo). The documents stay: the uploader still reads the answer, and
 * the SHA-256 still refuses the same file. Anything in doubt is kept: a photo that is not plainly refused and private, one
 * a place or a story lists, a file any document names, a document that cannot be read, a file of unknown age.
 */
import {
    FIRESTORE_PATHS,
    REJECTED_KEEP_DAYS,
    cityDocSchema,
    photoDocSchema,
    poiDocSchema,
    storyDocSchema,
    timestampToDate,
    type PhotoDoc,
} from '@hcm/shared';

import type { StoredDocument } from '../ports/documents.js';
import type { Ports } from '../ports/index.js';
import { isNightlyDue } from './manifests.js';

export type RejectedDeps = Pick<Ports, 'log' | 'documents' | 'blobs'>;

type StoredPhoto = StoredDocument<PhotoDoc>;

/** At most this many files a city a night, so the tick stays short; the rest go the next nights. */
export const REJECTED_DELETES_MAX = 500;
const KEEP_MS = REJECTED_KEEP_DAYS * 86_400_000;

/** `originals/photos/{city}/{photo}/{file}` and `review-held/{city}/{photo}/{file}`: the photo is the folder of the file. */
function photoIdOf(path: string): string {
    return path.split('/').at(-2) ?? '';
}

function isPast(time: Date | undefined, now: Date): boolean {
    return time !== undefined && now.getTime() - time.getTime() >= KEEP_MS;
}

/** Every private file a photo document names: its original, its versions' originals, its held pictures. */
function namedFiles({ original, versions = {}, heldImage }: PhotoDoc): string[] {
    const originals = [original, versions.improved?.original, versions.colorized?.original];
    const held = heldImage === undefined ? [] : [heldImage.web, heldImage.thumb];
    return [...originals.flatMap((file) => (file === undefined ? [] : [file.path])), ...held];
}

/** Refused, never shown, and holding nothing but the original it was refused with. */
function isPlainlyRefused(photo: PhotoDoc): boolean {
    const shown = photo.published || photo.image !== undefined;
    return photo.reviewStatus === 'refused' && !shown && photo.versions === undefined && photo.heldImage === undefined;
}

function isDue({ data }: StoredPhoto, now: Date): boolean {
    return isPlainlyRefused(data) && data.reviewedAt !== undefined && isPast(timestampToDate(data.reviewedAt), now);
}

/** The photo ids the city's places and stories list; undefined when one of them cannot be read (it may list any photo). */
async function listedPhotos(deps: RejectedDeps, cityId: string): Promise<ReadonlySet<string> | undefined> {
    const places = await deps.documents.query(FIRESTORE_PATHS.pois(cityId), poiDocSchema);
    const stories = await deps.documents.query(FIRESTORE_PATHS.stories(cityId), storyDocSchema);
    const unreadable = places.invalid.length + stories.invalid.length;
    if (unreadable > 0) {
        deps.log.warn('refused originals kept: places or stories cannot be read', { cityId, unreadable });
        return undefined;
    }
    return new Set([...places.documents, ...stories.documents].flatMap(({ data }) => data.photoIds ?? []));
}

/** The originals of the photos refused long enough ago, in their own folders, that nothing else names. */
async function refusedOriginals(deps: RejectedDeps, cityId: string, photos: readonly StoredPhoto[], now: Date): Promise<string[]> {
    const due = new Set(photos.filter((photo) => isDue(photo, now)).map(({ id }) => id));
    if (due.size === 0) {
        return [];
    }
    const files = (await deps.blobs.list('private', `originals/photos/${cityId}/`)).filter((path) => due.has(photoIdOf(path)));
    const listed = files.length === 0 ? undefined : await listedPhotos(deps, cityId);
    if (listed === undefined) {
        return [];
    }
    const named = new Set(photos.filter(({ id }) => !due.has(id)).flatMap(({ data }) => namedFiles(data)));
    return files.filter((path) => !listed.has(photoIdOf(path)) && !named.has(path));
}

/** The held pictures no photo names, past their time (a file without a date is kept). */
async function forgottenHeld(deps: RejectedDeps, held: readonly string[], photos: readonly StoredPhoto[], now: Date): Promise<string[]> {
    const named = new Set(photos.flatMap(({ data }) => namedFiles(data)));
    const old: string[] = [];
    for (const path of held.filter((candidate) => !named.has(candidate))) {
        if (isPast((await deps.blobs.stat('private', path))?.createdAt, now)) {
            old.push(path);
        }
    }
    return old;
}

/** Deletes each file on its own: one that fails is logged and waits for the next night, and the others still go. */
async function deleteFiles(deps: RejectedDeps, cityId: string, files: readonly string[]): Promise<string[]> {
    const deleted: string[] = [];
    for (const path of files) {
        try {
            await deps.blobs.delete('private', path);
            deleted.push(path);
        } catch (error) {
            deps.log.warn('refused picture not deleted, tried again the next night', { cityId, path, error: String(error) });
        }
    }
    return deleted;
}

async function sweepCity(deps: RejectedDeps, cityId: string, now: Date): Promise<void> {
    const held = await deps.blobs.list('private', `review-held/${cityId}/`);
    const refused = await deps.documents.count(FIRESTORE_PATHS.photos(cityId), [['reviewStatus', '==', 'refused']]);
    if (held.length + refused === 0) {
        return;
    }
    const photos = await deps.documents.query(FIRESTORE_PATHS.photos(cityId), photoDocSchema);
    const unreadable = new Set(photos.invalid.map(({ id }) => id));
    if (unreadable.size > 0) {
        deps.log.warn('refused originals kept: photos cannot be read', { cityId, unreadable: unreadable.size, photoIds: [...unreadable] });
    }
    // A photo that cannot be read may name any original, so none goes while there is one.
    const originals = unreadable.size > 0 ? [] : await refusedOriginals(deps, cityId, photos.documents, now);
    const forgotten = await forgottenHeld(
        deps,
        held.filter((path) => !unreadable.has(photoIdOf(path))),
        photos.documents,
        now,
    );
    const files = [...originals, ...forgotten].slice(0, REJECTED_DELETES_MAX);
    const deleted = await deleteFiles(deps, cityId, files);
    const counts = { originals: originals.length, held: forgotten.length, deleted: deleted.length, failed: files.length - deleted.length };
    deps.log.info('refused pictures cleaned up', { cityId, ...counts, photoIds: [...new Set(deleted.map(photoIdOf))] });
}

/**
 * The nightly sweep of every city, public or not; nothing outside the day's first tick after `NIGHTLY_HOUR_UTC`. A city that
 * fails is logged and the next ones still run; the first failure is thrown at the end, so the tick's record shows it.
 */
export async function sweepRejected(deps: RejectedDeps, now: Date, lastNightlyAt: Date | undefined): Promise<void> {
    if (!isNightlyDue(now, lastNightlyAt)) {
        return;
    }
    const cities = await deps.documents.query(FIRESTORE_PATHS.cities, cityDocSchema);
    const runs: Promise<void>[] = [];
    for (const { id } of cities.documents) {
        const run = sweepCity(deps, id, now);
        runs.push(run);
        await run.catch((error: unknown) => {
            deps.log.error('refused pictures of a city not cleaned up', { cityId: id, error: String(error) });
        });
    }
    await Promise.all(runs);
}
