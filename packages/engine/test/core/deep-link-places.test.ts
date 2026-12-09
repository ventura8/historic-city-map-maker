import { decodeHash, findOverlay, timelineLayers, withOverlayOpacity } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { displayedOverlays, initialState, withFrontLayer, withManifest, withYear } from '../../src/core/state.js';
import { applyDecodedHash, encodeViewerHash, hashLimits } from '../../src/core/url-sync.js';
import { layer, manifest } from './fixtures.js';

/** Place categories in `layers=` (2026-11-22: `layers=…,railways` read as a missing layer). */
describe('place categories in links', () => {
    const city = manifest();
    const loaded = withManifest(initialState('ro', 'system', 'unknown'), city);
    const visible = (state: typeof loaded): string[] =>
        state.overlays.filter((overlay) => overlay.kind === 'poi' && overlay.visible).map((overlay) => overlay.id);

    it('happyPath_aNamedCategoryIsKnownShowsAloneAndRoundTrips', () => {
        const applied = applyDecodedHash(loaded, decodeHash('#15/44.43/26.1&layers=strazi,kh4-1966', hashLimits(city)));
        expect(applied.unknownLayer).toBeUndefined();
        expect(visible(applied.state)).toEqual(['strazi']);
        expect(applied.state.year).toBe(1966);

        const again = applyDecodedHash(loaded, decodeHash(encodeViewerHash(applied.state, 'ro'), hashLimits(city)));
        expect(visible(again.state)).toEqual(['strazi']);
        expect(again.state.year).toBe(1966);
    });

    it('badPath_aLinkNamingNoCategoryKeepsTheirDefaultsAndAnUnknownIdStillSaysSo', () => {
        const applied = applyDecodedHash(loaded, decodeHash('#15/44.43/26.1&layers=kh4-1966,railways', hashLimits(city)));
        expect(visible(applied.state)).toEqual(visible(loaded));
        expect(applied.unknownLayer).toBe('railways');
    });
});

/** A layer that is on is never invisible (the owner, 2026-11-22: `op=<layer>:0` opened a blank map). */
describe('a layer on at opacity 0', () => {
    const city = manifest();
    const loaded = withManifest(initialState('ro', 'system', 'unknown'), city);

    it('happyPath_aLinkTurningALayerOnAt0OpensItAtItsDefaultOpacity @S-V23-HAPPY-ON-NEVER-INVISIBLE', () => {
        const applied = applyDecodedHash(loaded, decodeHash('#15/44.43/26.1&layers=kh4-1966&op=kh4-1966:0', hashLimits(city)));
        const layer = applied.state.overlays.find((overlay) => overlay.id === 'kh4-1966');
        expect(layer?.visible).toBe(true);
        expect(layer?.opacity).toBe(layer?.defaultOpacity);
    });

    it('badPath_opacity0IsNeverWrittenIntoTheLink @S-V23-BAD-ZERO-NOT-WRITTEN', () => {
        const applied = applyDecodedHash(loaded, decodeHash('#15/44.43/26.1&layers=kh4-1966', hashLimits(city)));
        const overlays = applied.state.overlays.map((overlay) => (overlay.id === 'kh4-1966' ? { ...overlay, opacity: 0 } : overlay));
        expect(encodeViewerHash({ ...applied.state, overlays }, 'ro')).not.toContain('kh4-1966:0');
    });
});

describe('place plan links', () => {
    const plan = layer({ id: 'plan', year: 1906, placeIds: ['casa-uranus'], defaultVisible: true, order: 2 });
    const city = manifest({ layers: [layer(), plan] });
    const ready = withManifest(initialState('ro', 'system', 'unknown'), city);
    const visible = (state: typeof ready) =>
        displayedOverlays(state)
            .filter((overlay) => overlay.visible)
            .map((overlay) => overlay.id);

    it('keeps the selected year and restores the plan above it', () => {
        expect(timelineLayers(city).map((entry) => entry.year)).toEqual([1966]);
        expect(visible(ready)).not.toContain('plan');
        const open = withFrontLayer(withYear(ready, 1966), 'plan');
        const restored = applyDecodedHash(ready, decodeHash(encodeViewerHash(open, 'ro'), hashLimits(city))).state;
        expect(restored).toMatchObject({ year: 1966, planId: 'plan', selectedPoiId: 'casa-uranus', sheet: 'poi' });
        expect(visible(restored)).toEqual(expect.arrayContaining(['kh4-1966', 'plan']));
        expect(applyDecodedHash(restored, { legacy: false }).state).toMatchObject({ sheet: 'none', planId: undefined });
        const photo = city.photos[0];
        if (photo === undefined) {
            throw new Error('fixture needs a photo');
        }
        expect(applyDecodedHash(restored, { legacy: false, photo: photo.id }).state.sheet).toBe('photo');
    });

    it('ignores a plan selected through the ordinary layer list or linked to an unrelated place', () => {
        const { state } = applyDecodedHash(ready, { legacy: false, layers: ['plan'], place: 'unknown', plan: 'plan' });
        expect(state.year).toBeNull();
        expect(visible(state)).not.toContain('plan');
        expect(withFrontLayer({ ...ready, selectedPoiId: 'other' }, 'plan').planId).toBeUndefined();
    });

    it('happyPath_aPlanDraggedToZeroReopensAtItsDefaultOpacity', () => {
        const atZero = { ...ready, overlays: withOverlayOpacity(ready.overlays, 'plan', 0) };
        const open = withFrontLayer(atZero, 'plan');
        expect(open.planId).toBe('plan');
        expect(findOverlay(open.overlays, 'plan')?.opacity).toBe(findOverlay(ready.overlays, 'plan')?.defaultOpacity);
    });

    it('badPath_aPlanAtAnOpacityOfItsOwnKeepsIt', () => {
        const dimmed = { ...ready, overlays: withOverlayOpacity(ready.overlays, 'plan', 0.4) };
        expect(findOverlay(withFrontLayer(dimmed, 'plan').overlays, 'plan')?.opacity).toBeCloseTo(0.4, 9);
    });

    it('happyPath_aPlanTheManifestStillHasStaysOpenWhenTheManifestLoadsAgain', () => {
        const open = withFrontLayer(withYear(ready, 1966), 'plan');
        const hash = decodeHash(encodeViewerHash(open, 'ro'), hashLimits(city));
        const again = applyDecodedHash(withManifest(open, city), hash).state;
        expect(again).toMatchObject({ planId: 'plan', selectedPoiId: 'casa-uranus', sheet: 'poi' });
        const without = manifest({ layers: [layer()] });
        const dropped = applyDecodedHash(withManifest(open, without), decodeHash(encodeViewerHash(open, 'ro'), hashLimits(without))).state;
        expect(dropped).toMatchObject({ planId: undefined, selectedPoiId: 'casa-uranus', sheet: 'poi' });
    });

    it('badPath_anUnknownOrForeignPlanStillOpensItsPlaceWithoutAPlan', () => {
        const unknown = applyDecodedHash(ready, { legacy: false, place: 'casa-uranus', plan: 'gone' }).state;
        expect(unknown).toMatchObject({ planId: undefined, selectedPoiId: 'casa-uranus', sheet: 'poi' });
        const other = manifest({ layers: [layer(), { ...plan, placeIds: ['strada'] }] });
        const foreign = applyDecodedHash(withManifest(ready, other), { legacy: false, place: 'casa-uranus', plan: 'plan' }).state;
        expect(foreign).toMatchObject({ planId: undefined, selectedPoiId: 'casa-uranus', sheet: 'poi' });
        expect(applyDecodedHash(ready, { legacy: false, place: 'missing', plan: 'gone' }).state.sheet).toBe('none');
    });
});
