import { createHash } from 'node:crypto';

import { FIRESTORE_PATHS, RASTER_PATHS, photoDocSchema, type LayerVersionDoc } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { MAP_PICTURE_MAX_PIXELS, webLongEdge } from '../../src/api/photo-derivative.js';
import { keepMapPictureFunction } from '../../src/imagery/map-picture.js';
import { failureOf } from '../admin/world.js';
import { encoded, jpeg } from '../photos/images.js';
import { adminCall } from '../publish/fakes.js';
import { CITY, NOW, at, needsGcpsVersion, readyWorld, seedVersion, type ImageryWorld } from './world.js';

const ID = 'archive-plan';
const RIGHTS = { year: '1842–1843', licence: 'PD', state: 'clear', author: 'Archive' } as const;
/** A stored scan whose bytes are not the ones `setup` wrote (its digest is another file's). */
const SCAN = { width: 2400, height: 100, sha256: 'b'.repeat(64), previewPath: 'scan.tif.jpg', previewScale: 0.5 } as const;

async function setup(overrides: Partial<LayerVersionDoc> = {}) {
    const world = await readyWorld();
    const base = needsGcpsVersion();
    const path = RASTER_PATHS.version(CITY, base.layerId, ID, 'scan.tif');
    const bytes = await encoded('tiff', 2400, 100);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    await world.deps.blobs.write('private', path, bytes, { contentType: 'image/tiff' });
    await seedVersion(world, ID, {
        ...base,
        jobId: ID,
        origin: 'archive',
        year: 1842,
        rights: RIGHTS,
        source: { kind: 'archive', archiveId: 'ar-0123456789abcdef', seriesId: 's-4054e55659a3', sheetCount: 1 },
        scan: { path, width: 2400, height: 100, sha256, previewPath: path + '.jpg', previewScale: 0.5 },
        help: { reason: 'low-confidence', note: 'Awaiting points.', at: at(NOW) },
        ...overrides,
    });
    return world;
}

function keep(world: ImageryWorld) {
    return keepMapPictureFunction(() => world.deps).run(adminCall({ cityId: CITY, versionId: ID }));
}

describe('webLongEdge', () => {
    it('keeps a scan within the pixel budget at its own size', () => {
        expect(webLongEdge(2400, 100)).toBe(2400);
        expect(webLongEdge(8000, MAP_PICTURE_MAX_PIXELS / 8000)).toBe(8000);
    });

    it('caps a narrow scan at the WebP edge limit', () => {
        expect(webLongEdge(20_000, 100)).toBe(16_383);
        expect(webLongEdge(100, 20_000)).toBe(16_383);
    });

    it('shrinks a scan over the pixel budget until its web copy fits the budget', () => {
        const edge = webLongEdge(20_000, 10_000);
        expect(edge).toBeLessThan(20_000);
        expect(edge * (edge / 2)).toBeLessThanOrEqual(MAP_PICTURE_MAX_PIXELS);
        expect((edge + 2) * ((edge + 2) / 2)).toBeGreaterThan(MAP_PICTURE_MAX_PIXELS);
    });
});

describe('keep archive scan as a map picture', () => {
    it('keeps the scan dimensions and reopens the same unpublished draft on retry @S-A120-HAPPY-KEEP-MAP-PICTURE', async () => {
        const world = await setup();
        const result = await keep(world);
        const saved = await world.deps.documents.get(FIRESTORE_PATHS.photo(CITY, result.photoId), photoDocSchema);
        expect(saved).toMatchObject({
            kind: 'map',
            year: 1842,
            yearEnd: 1843,
            credit: 'Archive',
            license: 'PD',
            published: false,
            image: { w: 2400, h: 100 },
        });
        expect(saved?.location).toBeUndefined();
        expect(await keep(world)).toEqual(result);
    });

    it('keeps the archive worker’s native-size image when its georeferencing scan is smaller', async () => {
        const native = await jpeg(3200, 100);
        const sha256 = createHash('sha256').update(native).digest('hex');
        const base = needsGcpsVersion();
        const stitched = {
            previewPath: 'preview.jpg',
            previewScale: 0.5,
            width: 3200,
            height: 100,
            method: 'single' as const,
            parts: 1,
            joined: 1,
            leftOut: [],
            leftOutCount: 0,
            mapPicture: { width: 3200, height: 100, sha256 },
        };
        const world = await setup({ help: { reason: 'low-confidence', note: 'Awaiting points.', at: at(NOW), stitched } });
        const path = RASTER_PATHS.version(CITY, base.layerId, ID, 'map-picture.jpg');
        await world.deps.blobs.write('private', path, native, { contentType: 'image/jpeg' });
        const { photoId } = await keep(world);
        const photo = await world.deps.documents.get(FIRESTORE_PATHS.photo(CITY, photoId), photoDocSchema);
        expect(photo?.image).toMatchObject({ w: 3200, h: 100 });
        expect(photo?.image?.web).toContain('/map.jpg');
    });

    it.each([
        [{ origin: 'usgs' }, 'apiError.imagery.versionState'],
        [{ rights: { ...RIGHTS, state: 'do-not-publish' } }, 'apiError.imagery.rightsUnconfirmed'],
        [{ rights: { ...RIGHTS, author: undefined } }, 'apiError.imagery.rightsUnconfirmed'],
        [{ scan: { ...SCAN, path: 'rasters/elsewhere/scan.tif' } }, 'apiError.imagery.versionState'],
        [
            { scan: { ...SCAN, path: RASTER_PATHS.version(CITY, needsGcpsVersion().layerId, ID, 'scan.tif') } },
            'apiError.imagery.versionState',
        ],
    ] as const)('refuses unavailable versions and incomplete rights @S-A120-BAD-MAP-PICTURE-RIGHTS', async (changes, code) => {
        const world = await setup(changes);
        expect(await failureOf(keep(world))).toMatchObject({ details: { code } });
    });

    it.each(['1840–1843', '1842–1841', '1842'])(
        'keeps no end year for a printed range %j that does not start at the catalogued year and end after it',
        async (year) => {
            const world = await setup({ rights: { ...RIGHTS, year } });
            const { photoId } = await keep(world);
            const saved = await world.deps.documents.get(FIRESTORE_PATHS.photo(CITY, photoId), photoDocSchema);
            expect(saved).toMatchObject({ year: 1842 });
            expect(saved?.yearEnd).toBeUndefined();
        },
    );
});
