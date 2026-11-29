import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Manifest, Photo } from '@hcm/shared';

import { defineHcmSearch, type HcmSearch } from '../../src/viewer/hcm-search.js';
import type { SearchResult } from '../../src/viewer/viewer-search.js';
import { defineKitDoubles, shadowQuery } from './doubles.js';
import { testManifest } from './fixtures.js';

beforeAll(() => {
    defineKitDoubles();
    defineHcmSearch();
});

function firstPhoto(manifest: Manifest): Photo {
    const photo = manifest.photos[0];
    if (photo === undefined) {
        throw new Error('Expected test manifest to contain at least one photo');
    }
    return photo;
}

async function mountSearch(manifest: Manifest | null = testManifest(), locale: 'ro' | 'en' = 'ro'): Promise<HcmSearch> {
    const el = document.createElement('hcm-search') as HcmSearch;
    el.manifest = manifest;
    el.locale = locale;
    document.body.append(el);
    await el.updateComplete;
    return el;
}

async function typeQuery(el: HcmSearch, value: string): Promise<HTMLInputElement> {
    const input = shadowQuery(el, 'input') as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await el.updateComplete;
    return input;
}

describe('<hcm-search>', () => {
    afterEach(() => {
        document.body.replaceChildren();
    });

    it('waits for three characters and a 300 ms pause, then cancels a superseded lookup', async () => {
        const el = await mountSearch();
        const search = vi.fn<NonNullable<HcmSearch['geocoder']>['search']>().mockResolvedValue([]);
        el.geocoder = { search };
        vi.useFakeTimers();
        try {
            await typeQuery(el, 'ab');
            await vi.advanceTimersByTimeAsync(300);
            expect(search).not.toHaveBeenCalled();
            await typeQuery(el, 'abc');
            await vi.advanceTimersByTimeAsync(299);
            expect(search).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(1);
            const first = search.mock.calls[0]?.[0];
            expect(first?.signal.aborted).toBe(false);
            await typeQuery(el, 'abcd');
            expect(first?.signal.aborted).toBe(true);
            await typeQuery(el, '');
            await vi.advanceTimersByTimeAsync(300);
            expect(search).toHaveBeenCalledTimes(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('happyPath_typingShowsResultsAndClickingSelectsOne', async () => {
        const manifest = testManifest();
        const el = await mountSearch(manifest, 'ro');
        const picked: SearchResult[] = [];
        el.addEventListener('hcm-search-select', (event) => {
            picked.push((event as CustomEvent<{ result: SearchResult }>).detail.result);
        });

        const samplePhoto = firstPhoto(manifest);
        await typeQuery(el, samplePhoto.title.ro.slice(0, 4));
        // An option of the combobox holds no button (axe's nested-interactive): the option itself takes the click.
        expect(el.renderRoot.querySelector('[role="option"] button')).toBeNull();
        const option = shadowQuery(el, '[role="option"].result');
        option.click();
        await el.updateComplete;

        expect(picked).toHaveLength(1);
        expect(picked[0]?.id).toBe(samplePhoto.id);
        expect(el.renderRoot.querySelector('.results')).toBeNull();
    });

    it('happyPath_keyboardNavigationSelectsAndEscapeCloses', async () => {
        const manifest = testManifest();
        const el = await mountSearch(manifest, 'en');
        const picked: SearchResult[] = [];
        el.addEventListener('hcm-search-select', (event) => {
            picked.push((event as CustomEvent<{ result: SearchResult }>).detail.result);
        });

        const input = await typeQuery(el, firstPhoto(manifest).title.ro.slice(0, 3));
        expect(input.hasAttribute('aria-activedescendant'), 'no option is active before an arrow').toBe(false);
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        await el.updateComplete;
        const active = input.getAttribute('aria-activedescendant') ?? '';
        expect(el.renderRoot.querySelector(`#${active}`)?.getAttribute('aria-selected'), 'the combobox names the active option').toBe(
            'true',
        );
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
        await el.updateComplete;
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        await el.updateComplete;
        expect(picked).toHaveLength(1);

        input.dispatchEvent(new Event('focus'));
        await el.updateComplete;
        expect(el.renderRoot.querySelector('.results')).not.toBeNull();

        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await el.updateComplete;
        expect(el.renderRoot.querySelector('.results')).toBeNull();
        expect(input.hasAttribute('aria-activedescendant'), 'a closed list names no option').toBe(false);
    });

    it('badPath_unmatchedQueryShowsEmptyMessageAndClearResets', async () => {
        const el = await mountSearch(testManifest(), 'en');
        await typeQuery(el, 'zzzz-unknown-place');
        expect(shadowQuery(el, '.empty').textContent).toContain('No matches found');

        const clear = shadowQuery(el, 'button.clear');
        const box = clear.getBoundingClientRect();
        expect([box.width, box.height], 'a 48 px target').toEqual([48, 48]);
        clear.click();
        await el.updateComplete;
        expect(el.query).toBe('');
        expect(el.renderRoot.querySelector('.results')).toBeNull();
    });

    it('badPath_nullManifestProducesNoResults', async () => {
        const el = await mountSearch(null, 'ro');
        await typeQuery(el, 'piata');
        expect(shadowQuery(el, '.empty').textContent).toContain('Nu am găsit');
    });
});
