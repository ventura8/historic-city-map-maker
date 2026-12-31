// The full-size rendition of a map picture (`publish/map-pictures.ts`): made once from its original and reused on the next
// build, and left as it is for a picture whose photo document has no original.
import { createHash } from 'node:crypto';

import { STORAGE_PATHS, type Manifest, type PhotoDoc } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import type { QueryResult } from '../../src/ports/documents.js';
import { withFullPictures } from '../../src/publish/map-pictures.js';
import { encoded } from '../photos/images.js';
import { CITY_ID, photoDoc } from './city.js';
import { contentDeps } from './fakes.js';

const THUMB = { web: 'https://example.org/web.webp', thumb: 'https://example.org/thumb.webp', w: 400, h: 20 };

/** The part of a manifest the renditions read: its city and its unplaced pictures (a map and a photo). */
function manifestWith(ids: readonly string[]): Manifest {
    const unplaced = [...ids.map((id) => ({ id, kind: 'map', image: THUMB })), { id: 'street', kind: 'photo', image: THUMB }];
    return { city: { id: CITY_ID }, unplaced } as unknown as Manifest;
}

function photos(docs: readonly (readonly [string, PhotoDoc])[]): QueryResult<PhotoDoc> {
    return { documents: docs.map(([id, data]) => ({ id, path: `cities/${CITY_ID}/photos/${id}`, data })), invalid: [] };
}

describe('withFullPictures', () => {
    it('happyPath_theRenditionIsMadeOnceAndReusedOnTheNextBuild', async () => {
        const deps = contentDeps();
        const bytes = await encoded('tiff', 2600, 120);
        const sha256 = createHash('sha256').update(bytes).digest('hex');
        const path = STORAGE_PATHS.photoOriginal(CITY_ID, 'plan', sha256, 'image/tiff');
        await deps.blobs.write('private', path, bytes, { contentType: 'image/tiff' });
        const docs = photos([
            ['plan', photoDoc('plan', { kind: 'map', original: { sha256, path, bytes: bytes.length, contentType: 'image/tiff' } })],
        ]);

        const first = await withFullPictures(deps, manifestWith(['plan']), docs);
        const reads = (): number => deps.blobs.recorder.calls.filter((call) => call.method === 'read').length;
        const readBefore = reads();
        const again = await withFullPictures(deps, manifestWith(['plan']), docs);

        expect(first.unplaced?.[0]?.image).toMatchObject({ w: 2600, h: 120 });
        expect(deps.blobs.paths('public')).toEqual([`photos/${CITY_ID}/plan/${sha256.slice(0, 8)}/map.jpg`]);
        expect(again.unplaced?.[0]?.image).toEqual(first.unplaced?.[0]?.image);
        expect([readBefore, reads()]).toEqual([1, 1]);
    });

    it('badPath_aPictureWithoutAnOriginalKeepsItsImage', async () => {
        const deps = contentDeps();

        const result = await withFullPictures(deps, manifestWith(['lost']), photos([]));

        expect(result.unplaced?.map((picture) => picture.image)).toEqual([THUMB, THUMB]);
        expect(deps.blobs.paths('public')).toEqual([]);
    });

    it('badPath_aManifestWithoutMapPicturesIsReturnedAsItIs', async () => {
        const manifest = manifestWith([]);

        await expect(withFullPictures(contentDeps(), manifest, photos([]))).resolves.toBe(manifest);
    });
});
