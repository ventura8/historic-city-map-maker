/**
 * The map pictures of a year (old maps with no place, `mapPictures`): listed under its dates in the year's panel, a pick
 * opens one alone in the full-size view, and they never make the menu's "with no place" entry.
 */
import type { Manifest, UnplacedPhoto } from '@hcm/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { menuActions } from '../../src/viewer/viewer-menu.js';
import { shadowQuery } from './doubles.js';
import { readyState } from './fake-store.js';
import { testManifest } from './fixtures.js';
import { EXPANDED, mountViewer, part, type Mounted } from './viewer-harness.js';

function picture(id: string, change: Partial<UnplacedPhoto> = {}): UnplacedPhoto {
    const [photo] = testManifest().photos;
    const entries = Object.entries(photo ?? {}).filter(([key]) => !['location', 'bearing', 'fov', 'yearEnd'].includes(key));
    return { ...(Object.fromEntries(entries) as unknown as UnplacedPhoto), id, title: { ro: 'Planul 1966', en: '1966 plan' }, ...change };
}

function withPictures(...unplaced: UnplacedPhoto[]): Manifest {
    return { ...testManifest(), unplaced };
}

/** 1966 with a second, dated layer, so its panel opens with no picture of its own. */
function twoDatesWith(...unplaced: UnplacedPhoto[]): Manifest {
    const manifest = testManifest((raw) => {
        const layers = raw['layers'] as Record<string, unknown>[];
        layers.push({ ...layers[1], id: 'kh4-1966b', date: '1966-09-03', order: 3 });
    });
    return { ...manifest, unplaced };
}

async function enterOn1966(manifest: Manifest): Promise<Mounted> {
    const mounted = await mountViewer(readyState(manifest, { year: 1966, locale: 'en' }), EXPANDED);
    shadowQuery(part(mounted, 'hcm-timeline'), '[role="slider"]').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, composed: true }),
    );
    await vi.waitFor(() => {
        expect(mounted.element.shadowRoot?.querySelector('hcm-date-menu')).not.toBeNull();
    });
    await mounted.element.updateComplete;
    return mounted;
}

describe('the map pictures of a year', () => {
    afterEach(() => {
        document.body.replaceChildren();
    });

    it('happyPath_aYearsMapPictureIsListedUnderItsDatesAndAPickOpensIt', async () => {
        const mounted = await enterOn1966(withPictures(picture('plan-1966', { kind: 'map', year: 1966 })));
        const section = part(mounted, 'hcm-date-menu section[slot="pictures"]');
        const button = section.querySelector('button');

        expect(section.getAttribute('role')).toBe('group');
        expect(button?.textContent.trim()).toBe('1966 plan');
        button?.click();
        await mounted.element.updateComplete;

        expect(mounted.store.callsOf('openPhoto')).toEqual([['plan-1966']]);
        expect(mounted.element.shadowRoot?.querySelector('hcm-date-menu'), 'the panel closes for the picture').toBeNull();
    });

    it('badPath_aMapPictureOfAnotherYearIsNotListed', async () => {
        const mounted = await enterOn1966(twoDatesWith(picture('plan-1977', { kind: 'map', year: 1977 })));

        expect(mounted.element.shadowRoot?.querySelector('hcm-date-menu section[slot="pictures"]')).toBeNull();
    });

    it('happyPath_aMapPictureOpensAloneInTheFullSizeView', async () => {
        const plan = picture('plan-1966', { kind: 'map', year: 1966 });
        const mounted = await mountViewer(
            readyState(withPictures(plan), { year: 1966, selectedPhotoId: 'plan-1966', sheet: 'photo', lightbox: true }),
            EXPANDED,
        );

        const lightbox = part(mounted, 'hcm-lightbox') as HTMLElement & { photos: readonly { id: string }[] };
        expect(lightbox.photos.map((photo) => photo.id)).toEqual(['plan-1966']);
    });

    it('badPath_aPlacedPhotoStillPagesThroughItsYearsPhotos', async () => {
        const manifest = withPictures(picture('plan-1966', { kind: 'map', year: 1966 }));
        const [first] = manifest.photos;
        const mounted = await mountViewer(
            readyState(manifest, { year: null, selectedPhotoId: first?.id ?? null, sheet: 'photo', lightbox: true }),
            EXPANDED,
        );

        const lightbox = part(mounted, 'hcm-lightbox') as HTMLElement & { photos: readonly { id: string }[] };
        expect(lightbox.photos).toHaveLength(manifest.photos.length);
    });

    it('happyPath_onlyAPhotoWithNoPlaceThatIsNoMapMakesTheMenusEntry', () => {
        const menu = (manifest: Manifest) => menuActions({ webgl: true, layersDocked: false, manifest });

        expect(menu(withPictures(picture('lost', { kind: 'ground' })))).toContain('unplaced');
        expect(menu(withPictures(picture('plan-1966', { kind: 'map', year: 1966 })))).not.toContain('unplaced');
    });
});
