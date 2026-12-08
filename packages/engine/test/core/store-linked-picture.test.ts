import { describe, expect, it } from 'vitest';

import { manifest, omit, photo } from './fixtures.js';
import { loaded } from './harness.js';

/** A map picture linked to a live layer (`layerId`): opening it opens the layer, not the lightbox. */
function withPicture(layerId: string): unknown {
    const picture = { ...omit(photo(), 'location', 'bearing', 'fov'), id: 'plan-1966', kind: 'map', year: 1966, credit: 'Arhiva' };
    return { ...manifest(), unplaced: [{ ...picture, layerId }] };
}

describe('a map picture shown on the map as a layer', () => {
    it('happyPath_openingTheLinkedPictureOpensItsLayer @S-A241-HAPPY-PICTURE-LAYER', async () => {
        const { store } = await loaded({ manifest: withPicture('kh9-1980') });

        store.openPhoto('plan-1966');

        expect(store.getState()).toMatchObject({ year: 1980, front: 'kh9-1980', lightbox: false, selectedPhotoId: null });
    });

    it('badPath_aPictureLinkedToAnUnlistedLayerOpensInTheLightbox @S-A241-BAD-PICTURE-LAYER-GONE', async () => {
        const { store } = await loaded({ manifest: withPicture('gone') });

        store.openPhoto('plan-1966');

        expect(store.getState()).toMatchObject({ selectedPhotoId: 'plan-1966', lightbox: true });
    });
});
