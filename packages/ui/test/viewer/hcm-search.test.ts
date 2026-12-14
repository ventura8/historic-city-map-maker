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

    it('happyPath_theOpenListIsMarkedOnTheHostAndClearedWhenEmptied', async () => {
        // A short window's leading column steps aside while the list is open (the tour at 915 x 412, 2026-11-29).
        const el = await mountSearch();
        expect(el.hasAttribute('open')).toBe(false);

        await typeQuery(el, 'str');
        expect(el.hasAttribute('open')).toBe(true);

        await typeQuery(el, '');
        expect(el.hasAttribute('open')).toBe(false);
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
        const input = await typeQuery(el, 'zzzz-unknown-place');
        expect(shadowQuery(el, '.empty').textContent).toContain('No matches found');

        const field = shadowQuery(el, '.field').getBoundingClientRect();
        const clear = shadowQuery(el, '.field > hcm-icon-button[icon="close"]');
        expect(field.height).toBe(56);
        expect(getComputedStyle(input).fontSize).toBe('16px');
        expect(input.getBoundingClientRect().right).toBeLessThan(clear.getBoundingClientRect().left);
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

describe('<hcm-search>: places of today and stray keys', () => {
    afterEach(() => {
        document.body.replaceChildren();
    });

    it('happyPath_todaysPlacesFollowTheManifestResultsAndAClickPicksOne', async () => {
        const manifest = testManifest();
        const el = await mountSearch(manifest, 'en');
        const place = { id: 'today-1', title: 'Piața Romană', subtitle: 'Bucharest', center: [26.09, 44.44] as const };
        el.geocoder = { search: () => Promise.resolve([place]) };
        const picked: SearchResult[] = [];
        el.addEventListener('hcm-search-select', (event) => {
            picked.push((event as CustomEvent<{ result: SearchResult }>).detail.result);
        });
        vi.useFakeTimers();
        try {
            await typeQuery(el, firstPhoto(manifest).title.ro.slice(0, 4));
            const manifestCount = el.renderRoot.querySelectorAll('[role="option"]').length;
            await vi.advanceTimersByTimeAsync(300);
            await el.updateComplete;
            const group = shadowQuery(el, '[role="group"]');
            expect(group.getAttribute('aria-label')).toBe('Places today');
            expect(group.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
            const options = [...el.renderRoot.querySelectorAll('[role="option"]')];
            expect(options).toHaveLength(manifestCount + 1);
            expect(options.at(-1)?.id, 'the place is numbered after the manifest results').toBe(
                `hcm-search-results-${String(manifestCount)}`,
            );
            (options.at(-1) as HTMLElement).click();
        } finally {
            vi.useRealTimers();
        }
        expect(picked).toEqual([expect.objectContaining({ id: 'today-1', kind: 'today', icon: 'place' })]);
    });

    it('badPath_aFailedLookupSaysSoBesideAndInsteadOfTheResults', async () => {
        const manifest = testManifest();
        const el = await mountSearch(manifest, 'en');
        el.geocoder = { search: () => Promise.reject(new Error('offline')) };
        vi.useFakeTimers();
        try {
            await typeQuery(el, firstPhoto(manifest).title.ro.slice(0, 4));
            await vi.advanceTimersByTimeAsync(300);
            await el.updateComplete;
            expect(el.renderRoot.querySelectorAll('[role="option"]').length).toBeGreaterThan(0);
            expect(shadowQuery(el, '.results > p[role="status"]').textContent).toContain('Current places could not load');

            await typeQuery(el, 'zzzz-unknown-place');
            await vi.advanceTimersByTimeAsync(300);
            await el.updateComplete;
        } finally {
            vi.useRealTimers();
        }
        expect(shadowQuery(el, '.empty').textContent).toContain('Current places could not load');
    });

    it('badPath_keysOnAClosedListAndAStaleActiveIndexPickNothing', async () => {
        const manifest = testManifest();
        const el = await mountSearch(manifest, 'en');
        const picked: unknown[] = [];
        el.addEventListener('hcm-search-select', (event) => {
            picked.push(event);
        });
        const input = await typeQuery(el, firstPhoto(manifest).title.ro.slice(0, 4));
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
        await el.updateComplete;
        expect(el.activeIndex, 'a letter moves no option').toBe(-1);

        el.activeIndex = 999;
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        await el.updateComplete;
        expect(picked).toHaveLength(0);

        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await el.updateComplete;
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        await el.updateComplete;
        expect(el.activeIndex, 'a closed list takes no arrow').toBe(-1);
        expect(el.renderRoot.querySelector('.results')).toBeNull();
    });
});
