import { STORAGE_PATHS } from '@hcm/shared';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { processPhotoUpload } from '../../src/photos/upload.js';
import { contentDeps } from '../publish/fakes.js';
import { jpeg } from './images.js';
import { CITY, photo, seedPhoto, uploaded } from './world.js';

describe('public photo dimensions', () => {
    it('keeps a 2882 by 2082 original at full size @S-A08-HAPPY-FULL-SIZE', async () => {
        const deps = contentDeps();
        await seedPhoto(deps, 'p1');

        await processPhotoUpload(deps, uploaded(deps, 'p1', await jpeg(2882, 2082)));

        const image = (await photo(deps, 'p1'))?.image;
        expect(image).toMatchObject({ w: 2882, h: 2082 });
        const path = STORAGE_PATHS.photoDerivative(CITY, 'p1', image?.sha256 ?? '', 'web');
        expect(await sharp(deps.blobs.object('public', path)?.bytes).metadata()).toMatchObject({ width: 2882, height: 2082 });
    });

    it('scales an original over 48 MP to the pixel budget @S-A08-BAD-PIXEL-BUDGET', async () => {
        const deps = contentDeps();
        await seedPhoto(deps, 'p1');

        await processPhotoUpload(deps, uploaded(deps, 'p1', await jpeg(8000, 6400)));

        const image = (await photo(deps, 'p1'))?.image;
        expect(image).toMatchObject({ w: 7745, h: 6196 });
        expect(Number(image?.w) * Number(image?.h)).toBeLessThanOrEqual(48_000_000);
        const path = STORAGE_PATHS.photoDerivative(CITY, 'p1', image?.sha256 ?? '', 'web');
        expect(await sharp(deps.blobs.object('public', path)?.bytes).metadata()).toMatchObject({ width: 7745, height: 6196 });
    });
});
