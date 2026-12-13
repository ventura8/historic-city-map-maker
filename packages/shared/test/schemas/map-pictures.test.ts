import { describe, expect, it } from 'vitest';

import { linkedPictureLayer, listedMapPictures, mapPictures, pictureYears, timelineEntries } from '../../src/schemas/map-pictures.js';
import { manifestSchema, photoSchema, unplacedPhotoSchema } from '../../src/schemas/manifest.js';
import { validManifest, validPoi } from '../fixtures/manifest.js';

const picture = {
    kind: 'map',
    id: 'plan',
    title: { ro: 'Plan' },
    year: 1842,
    yearEnd: 1843,
    credit: 'Archive',
    license: 'PD',
    links: [],
    image: { thumb: 'thumb.webp', web: 'full.webp', w: 100, h: 80 },
};

describe('map pictures', () => {
    it('includes every dated year and keeps ordinary unplaced photos separate', () => {
        const map = unplacedPhotoSchema.parse(picture);
        const ordinary = { ...map, kind: undefined, year: undefined, yearEnd: undefined, id: 'ordinary' };
        const manifest = manifestSchema.parse({ ...validManifest(), layers: [], unplaced: [ordinary, map] });
        expect(mapPictures(manifest)).toEqual([map]);
        expect(timelineEntries(manifest)).toEqual([{ year: 1842 }, { year: 1843 }]);
        expect(timelineEntries()).toEqual([]);
        expect(pictureYears(ordinary)).toEqual([]);
        expect(pictureYears({ ...map, yearEnd: undefined })).toEqual([1842]);
    });

    it.each([{ featured: true }, { facts: { yearBuilt: 1800 } }])(
        'keeps pictures of featured places out of timeline years and menus (%j)',
        (flags) => {
            const site = { ...validPoi(), ...flags };
            const linked = { ...picture, placeIds: ['casa-uranus'] };
            const manifest = manifestSchema.parse({ ...validManifest(), layers: [], pois: [site], unplaced: [linked] });
            expect(timelineEntries(manifest)).toEqual([]);
            expect(listedMapPictures(manifest)).toEqual([]);
            expect(mapPictures(manifest)).toHaveLength(1);
        },
    );

    it.each(['credit', 'year', 'license'])('requires %s', (field) => {
        expect(unplacedPhotoSchema.safeParse({ ...picture, [field]: undefined }).success).toBe(false);
    });

    it('refuses a map picture in the marker collection', () => {
        expect(photoSchema.safeParse({ ...picture, location: { lng: 26, lat: 44 } }).success).toBe(false);
    });

    it('opens a picture linked to a listed layer as that layer and lists it no more', () => {
        const base = manifestSchema.parse(validManifest());
        const layerId = base.layers[0]?.id ?? '';
        const linked = unplacedPhotoSchema.parse({ ...picture, layerId });
        const manifest = manifestSchema.parse({ ...base, unplaced: [linked] });
        expect(listedMapPictures(manifest)).toEqual([]);
        expect(linkedPictureLayer(manifest, 'plan')).toBe(layerId);
        expect(timelineEntries(manifest)).toEqual(manifest.layers);
    });

    it('lists a picture whose layer the manifest does not list, and links nothing for an unknown id', () => {
        const stray = unplacedPhotoSchema.parse({ ...picture, layerId: 'gone' });
        const manifest = manifestSchema.parse({ ...validManifest(), layers: [], unplaced: [stray] });
        expect(listedMapPictures(manifest)).toEqual([stray]);
        expect(linkedPictureLayer(manifest, 'plan')).toBeUndefined();
        expect(linkedPictureLayer(manifest, 'other')).toBeUndefined();
        expect(linkedPictureLayer(manifest, null)).toBeUndefined();
        expect(unplacedPhotoSchema.safeParse({ ...picture, layerId: 'bad id!' }).success).toBe(false);
    });
});
