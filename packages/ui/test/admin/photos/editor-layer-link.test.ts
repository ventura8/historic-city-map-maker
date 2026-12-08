/** A map picture's "Shown on the map as layer" picker (`editor-layer-link.ts`) over real Lit. */
import { render } from 'lit';
import { afterEach, describe, expect, it } from 'vitest';

import { layerLinkField, type LayerLinkInput } from '../../../src/admin/photos/editor-layer-link.js';
import { VALUE } from './fixtures.js';

let host: HTMLElement | null = null;

const LAYERS = [{ id: 'planul-1911', label: { ro: 'Planul din 1911', en: '1911 plan' } }];

function field(overrides: Partial<LayerLinkInput>, patches: unknown[]): HTMLElement {
    host ??= document.body.appendChild(document.createElement('div'));
    render(
        layerLinkField({
            locale: 'en',
            value: { ...VALUE, kind: 'map' },
            layers: LAYERS,
            readOnly: false,
            edit: (patch) => patches.push(patch),
            ...overrides,
        }),
        host,
    );
    return host;
}

function choose(element: HTMLElement, value: string): void {
    const select = element.querySelector<HTMLSelectElement>('#photo-layer');
    if (select === null) {
        throw new Error('no picker');
    }
    select.value = value;
    select.dispatchEvent(new Event('change'));
}

function labels(element: HTMLElement): string[] {
    return [...element.querySelectorAll('option')].map((option) => option.textContent.trim());
}

describe('the photo editor: shown on the map as layer', () => {
    afterEach(() => {
        host?.remove();
        host = null;
    });

    it('happyPath_aMapPictureIsLinkedToALayer_andUnlinked @S-A241-HAPPY-PICTURE-LAYER', () => {
        const patches: unknown[] = [];
        const element = field({}, patches);
        expect(labels(element)).toEqual(['No layer (the picture is listed on its own)', '1911 plan (planul-1911)']);

        choose(element, 'planul-1911');
        choose(element, '');

        expect(patches).toEqual([{ layerId: 'planul-1911' }, { layerId: undefined }]);
        expect(labels(field({ locale: 'ro' }, []))[1]).toBe('Planul din 1911 (planul-1911)');
    });

    it('badPath_aStreetPhotoHasNoPicker_andALinkToAGoneLayerStaysListedByItsId @S-A241-BAD-PICTURE-LAYER-GONE', () => {
        expect(field({ value: VALUE }, []).querySelector('#photo-layer')).toBeNull();

        const element = field({ value: { ...VALUE, kind: 'map', layerId: 'gone' }, layers: [{ id: 'x', label: { ro: 'X' } }] }, []);
        expect(labels(element)).toContain('gone');
        expect(element.querySelector<HTMLSelectElement>('#photo-layer')?.value).toBe('gone');
    });
});
