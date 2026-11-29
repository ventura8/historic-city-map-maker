import { describe, expect, it } from 'vitest';

import { mapPictures, pictureYears, timelineEntries } from '../../src/schemas/map-pictures.js';
import { manifestSchema, photoSchema, unplacedPhotoSchema } from '../../src/schemas/manifest.js';
import { validManifest } from '../fixtures/manifest.js';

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

    it.each(['credit', 'year', 'license'])('requires %s', (field) => {
        expect(unplacedPhotoSchema.safeParse({ ...picture, [field]: undefined }).success).toBe(false);
    });

    it('refuses a map picture in the marker collection', () => {
        expect(photoSchema.safeParse({ ...picture, location: { lng: 26, lat: 44 } }).success).toBe(false);
    });
});
