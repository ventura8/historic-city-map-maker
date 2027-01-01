import { describe, expect, it } from 'vitest';

import { manifest, omit, photo } from './fixtures.js';
import { loaded } from './harness.js';

/** A map picture linked to a live layer (`layerId`): opening it opens the layer, not the lightbox. */
function withPicture(layerId: string): unknown {
    const picture = { ...omit(photo(), 'location', 'bearing', 'fov'), id: 'plan-1966', kind: 'map', year: 1966, credit: 'Arhiva' };
    return { ...manifest(), unplaced: [{ ...picture, layerId }] };
}

function withPlacePicture(): { readonly data: unknown; readonly placeId: string } {
    const base = manifest() as { pois?: { id: string }[] };
    const placeId = base.pois?.[0]?.id ?? '';
    const picture = { ...omit(photo(), 'location', 'bearing', 'fov'), id: 'plan', kind: 'map', year: 1906, credit: 'Arhiva' };
    return { data: { ...base, unplaced: [{ ...picture, placeIds: [placeId] }] }, placeId };
}

describe("a map picture of a place, opened from the place's page", () => {
    it('happyPath_closingItReturnsToThePlace @S-V80-HAPPY-PLACE-PICTURE', async () => {
        const { data, placeId } = withPlacePicture();
        const { store } = await loaded({ manifest: data });
        store.openPoi(placeId);

        store.openPhoto('plan');
        expect(store.getState()).toMatchObject({ selectedPhotoId: 'plan', selectedPoiId: placeId, sheet: 'poi', lightbox: true });

        store.setLightbox(false);
        expect(store.getState()).toMatchObject({ selectedPhotoId: null, selectedPoiId: placeId, sheet: 'poi', lightbox: false });
    });

    it('badPath_openedFromElsewhereItClosesToTheMap @S-V80-BAD-PICTURE-ELSEWHERE', async () => {
        const { store } = await loaded({ manifest: withPlacePicture().data });

        store.openPhoto('plan');
        expect(store.getState()).toMatchObject({ selectedPhotoId: 'plan', selectedPoiId: null, sheet: 'none', lightbox: true });

        store.setLightbox(false);
        expect(store.getState()).toMatchObject({ selectedPhotoId: null, sheet: 'none', lightbox: false });
    });
});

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
