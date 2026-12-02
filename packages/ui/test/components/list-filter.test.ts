import { axeViolations } from '@hcm/test-support/axe';
import { html } from 'lit';
import { afterEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { defineHcmListFilter, hashQuery, withHashQuery, type HcmListFilter } from '../../src/components/list-filter.js';
import { cleanup, fixture, recordEvents, shadowPart } from '../helpers.js';

defineHcmListFilter();

function filterOf(hashKey = ''): Promise<HcmListFilter> {
    return fixture<HcmListFilter>(
        html`<hcm-list-filter
            label="Filter the list"
            clear-label="Clear the text"
            empty-text="Nothing matches."
            clear-filter-label="Clear filter"
            hash-key=${hashKey}
        ></hcm-list-filter>`,
    );
}

describe('the hash query', () => {
    it('happyPath_readsAndWritesTheQueryAfterTheRoute', () => {
        expect(hashQuery('#/layers?q=1982')).toBe('1982');
        expect(hashQuery('#/layers')).toBe('');
        expect(withHashQuery('#/layers', 'kh 9')).toBe('#/layers?q=kh+9');
        expect(withHashQuery('#/layers?q=1982&x=1', ' ')).toBe('#/layers?x=1');
        expect(withHashQuery('#/layers?q=1982', '')).toBe('#/layers');
    });
});

describe('<hcm-list-filter>', () => {
    afterEach(() => {
        cleanup();
        history.replaceState(null, '', location.pathname);
    });

    it('happyPath_typingFiresTheQueryAndTheClearButtonEmptiesIt', async () => {
        const filter = await filterOf();
        const events = recordEvents(filter, 'hcm-filter');

        await userEvent.type(page.getByRole('searchbox', { name: 'Filter the list' }), '1982');
        expect(filter.value).toBe('1982');
        await userEvent.click(page.getByRole('button', { name: 'Clear the text' }));

        expect(filter.value).toBe('');
        expect(events.at(-1)).toEqual({ query: '' });
        expect(await axeViolations(filter)).toEqual([]);
    });

    it('happyPath_aValueSetWithOnlyChangeSticksThroughARedraw @S-A18-HAPPY-JOBS-FILTER', async () => {
        const filter = await filterOf();
        const events = recordEvents(filter, 'hcm-filter');
        const input = shadowPart(filter, 'input') as HTMLInputElement;
        input.value = 'units';
        input.dispatchEvent(new Event('change', { bubbles: true }));
        filter.empty = true;
        await filter.updateComplete;
        expect(input.value).toBe('units');
        expect(filter.value).toBe('units');
        // The same value again (input then change) is said once.
        input.dispatchEvent(new Event('input', { bubbles: true }));
        expect(events).toHaveLength(1);
    });

    it('badPath_aRedrawWithoutANewValueLeavesTheTypedTextAlone @S-A18-BAD-JOBS-FILTER-NONE', async () => {
        const filter = await filterOf();
        const input = shadowPart(filter, 'input') as HTMLInputElement;
        input.value = 'half typed';
        filter.empty = true;
        await filter.updateComplete;
        expect(input.value).toBe('half typed');
    });

    it('happyPath_theQueryLivesInTheHash', async () => {
        history.replaceState(null, '', '#/layers?q=corona');
        const filter = await filterOf('q');
        expect(filter.value).toBe('corona');

        await userEvent.click(page.getByRole('button', { name: 'Clear the text' }));
        expect(location.hash).toBe('#/layers');
        await userEvent.type(page.getByRole('searchbox', { name: 'Filter the list' }), 'x');
        expect(location.hash).toBe('#/layers?q=x');
    });

    it('badPath_noMatchesSaysSoAndClearFilterResetsIt', async () => {
        const filter = await filterOf();
        await userEvent.type(page.getByRole('searchbox', { name: 'Filter the list' }), 'zzz');
        filter.empty = true;
        await filter.updateComplete;

        await expect.element(page.getByText('Nothing matches.')).toBeVisible();
        expect(await axeViolations(filter)).toEqual([]);
        await userEvent.click(page.getByRole('button', { name: 'Clear filter' }));
        expect(filter.value).toBe('');
    });

    it('badPath_escapeClearsAndAnEmptyBoxIgnoresIt', async () => {
        const filter = await filterOf();
        const box = page.getByRole('searchbox', { name: 'Filter the list' });
        await userEvent.type(box, 'ab');
        await userEvent.keyboard('{Escape}');
        expect(filter.value).toBe('');
        const events = recordEvents(filter, 'hcm-filter');
        await userEvent.keyboard('{Escape}');
        expect(events).toEqual([]);
    });
});
