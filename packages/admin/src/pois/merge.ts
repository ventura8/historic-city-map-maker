/**
 * Merging a duplicate place into an existing target place: moves linked photos and media (`placeIds` on photos and
 * layers), keeps both categories (`extraCategories`), preserves unique links, and deletes the source place when it
 * already existed in Firestore.
 */
import {
    FIRESTORE_PATHS,
    layerDocSchema,
    MAX_EXTRA_CATEGORIES,
    MAX_LINKS,
    MAX_MEDIA_PLACES,
    MAX_POI_PHOTOS,
    photoDocSchema,
    type Schema,
} from '@hcm/shared';

import type { Clock } from '../app/ports.js';
import { readOnce } from '../content/read-once.js';
import type { ContentServices, ContentStore, WriteOutcome } from '../content/services.js';
import { docFieldsOf, type PoiItem, type PoiLink, type PoiValue } from './model.js';

/** Combines `target`'s and `source`'s categories, keeping `target.category` primary and the rest in `extraCategories`. */
export function mergedCategories(target: PoiValue, source: PoiValue): readonly string[] | undefined {
    const all = [target.category, ...(target.extraCategories ?? []), source.category, ...(source.extraCategories ?? [])];
    const extras = [...new Set(all)].filter((id) => id !== '' && id !== target.category).slice(0, MAX_EXTRA_CATEGORIES);
    return extras.length > 0 ? extras : undefined;
}

/** Combines `photoIds` from `target` and `source`, deduplicated and capped at `MAX_POI_PHOTOS`. */
export function mergedPhotoIds(target: readonly string[], source: readonly string[]): readonly string[] {
    return [...new Set([...target, ...source])].slice(0, MAX_POI_PHOTOS);
}

/** Combines `links` from `target` and `source`, deduplicated by URL and capped at `MAX_LINKS`. */
export function mergedLinks(target: readonly PoiLink[], source: readonly PoiLink[]): readonly PoiLink[] {
    const seen = new Set(target.map((link) => link.url));
    const added = source.filter((link) => !seen.has(link.url));
    return [...target, ...added].slice(0, MAX_LINKS);
}

/** Builds the merged `PoiValue` for `target` absorbing `source`. */
export function mergedPlaceValue(target: PoiValue, source: PoiValue): PoiValue {
    const extraCategories = mergedCategories(target, source);
    return {
        ...target,
        ...(extraCategories === undefined ? {} : { extraCategories }),
        photoIds: mergedPhotoIds(target.photoIds, source.photoIds),
        links: mergedLinks(target.links, source.links),
    };
}

/** Replaces `sourceId` with `targetId` in a media document's `placeIds`, deduplicated and capped. */
export function rewrittenPlaceIds(placeIds: readonly string[], sourceId: string, targetId: string): readonly string[] {
    return [...new Set(placeIds.map((id) => (id === sourceId ? targetId : id)))].slice(0, MAX_MEDIA_PLACES);
}

/** Moves `placeIds` references from `sourceId` to `targetId` in one collection (`photos` or `layers`). */
async function moveMediaCollection<T extends { readonly placeIds?: readonly string[] | undefined }>(
    services: Pick<ContentServices, 'store' | 'clock'>,
    collectionPath: string,
    schema: Schema<T>,
    move: { readonly sourceId: string; readonly targetId: string },
): Promise<WriteOutcome> {
    const { sourceId, targetId } = move;
    const answer = await readOnce(services, collectionPath, schema, { where: [['placeIds', 'array-contains', sourceId]] });
    if (answer.page === null) {
        return { ok: false, reason: answer.failure };
    }
    for (const doc of answer.page.docs) {
        const nextIds = rewrittenPlaceIds(doc.data.placeIds ?? [], sourceId, targetId);
        const outcome = await services.store.update(`${collectionPath}/${doc.id}`, { placeIds: nextIds }, doc.version);
        if (!outcome.ok) {
            return outcome;
        }
    }
    return { ok: true };
}

export interface MergeRequest {
    readonly store: ContentStore;
    readonly clock: Clock;
    readonly cityId: string;
    readonly sourceId: string;
    readonly sourceIsNew: boolean;
    readonly sourceVersion: string | null;
    readonly sourceValue: PoiValue;
    readonly target: PoiItem;
}

/** Rewrites `placeIds` on referencing photos and layers, then removes the existing source place. */
async function moveMediaAndRemove(request: MergeRequest): Promise<WriteOutcome> {
    const { store, clock, cityId, sourceId, sourceVersion, target } = request;
    const services = { store, clock };
    const move = { sourceId, targetId: target.id };
    const photosMoved = await moveMediaCollection(services, FIRESTORE_PATHS.photos(cityId), photoDocSchema, move);
    if (!photosMoved.ok) {
        return photosMoved;
    }
    const layersMoved = await moveMediaCollection(services, FIRESTORE_PATHS.layers(cityId), layerDocSchema, move);
    if (!layersMoved.ok) {
        return layersMoved;
    }
    return store.remove(FIRESTORE_PATHS.poi(cityId, sourceId), sourceVersion);
}

/**
 * Merges `sourceValue` into `target`: updates `target` with combined categories, photos and links; if `source` already
 * exists in Firestore, rewrites `placeIds` on referencing photos and layers and deletes `source`.
 */
export async function mergePlaceInto(request: MergeRequest): Promise<WriteOutcome> {
    const { store, cityId, sourceIsNew, sourceValue, target } = request;
    const merged = mergedPlaceValue(target.value, sourceValue);
    const updated = await store.update(FIRESTORE_PATHS.poi(cityId, target.id), docFieldsOf(merged), target.version);
    if (!updated.ok || sourceIsNew) {
        return updated;
    }
    return moveMediaAndRemove(request);
}
