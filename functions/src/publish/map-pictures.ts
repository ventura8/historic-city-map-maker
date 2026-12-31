import { IMMUTABLE_CACHE_CONTROL, STORAGE_PATHS, mapPictures, publicObjectUrl, type Manifest, type PhotoDoc } from '@hcm/shared';

import type { QueryResult } from '../ports/documents.js';
import type { Ports } from '../ports/index.js';

type Deps = Pick<Ports, 'blobs' | 'images' | 'config'>;

/** A map uploaded through Photos can have been processed as an ordinary 2048 px photo before its editor chose its kind. */
async function fullImage(deps: Deps, cityId: string, photoId: string, original: NonNullable<PhotoDoc['original']>) {
    const { sha256, contentType } = original;
    const source = STORAGE_PATHS.photoOriginal(cityId, photoId, sha256, contentType);
    const target = STORAGE_PATHS.photoDerivative(cityId, photoId, sha256, 'web').replace(/full\.webp$/u, 'map.jpg');
    const web = publicObjectUrl(deps.config.buckets.public, target);
    const cached = await deps.blobs.stat('public', target);
    if (cached !== undefined) {
        return { web, w: Number(cached.customMetadata['width']), h: Number(cached.customMetadata['height']) };
    }
    const bytes = await deps.blobs.read('private', source);
    const { width, height } = await deps.images.inspect(bytes);
    const jpeg = await deps.images.jpeg(bytes, Math.max(width, height), true);
    await deps.blobs.write('public', target, jpeg, {
        contentType: 'image/jpeg',
        cacheControl: IMMUTABLE_CACHE_CONTROL,
        customMetadata: { width: String(width), height: String(height) },
    });
    return { web, w: width, h: height };
}

/** Only pictures admitted by the manifest validation and review gates get a public full-size rendition. */
export async function withFullPictures(deps: Deps, manifest: Manifest, photos: QueryResult<PhotoDoc>): Promise<Manifest> {
    const pictures = mapPictures(manifest);
    if (pictures.length === 0) {
        return manifest;
    }
    const originals = new Map(photos.documents.map(({ id, data }) => [id, data.original]));
    for (const picture of pictures) {
        const original = originals.get(picture.id);
        if (original !== undefined) {
            picture.image = { ...picture.image, ...(await fullImage(deps, manifest.city.id, picture.id, original)) };
        }
    }
    return manifest;
}
