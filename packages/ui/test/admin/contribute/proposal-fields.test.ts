/** Value fields of a proposal (`proposal-fields.ts`): coordinates, bearing and date inputs. */
import type { SuggestionProposal } from '@hcm/shared';
import { html, type TemplateResult } from 'lit';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { bearingField, coordinateField, dateFields } from '../../../src/admin/contribute/proposal-fields.js';
import { cleanup, fixture, part } from '../../helpers.js';

afterEach(cleanup);

async function mountFields(template: TemplateResult): Promise<HTMLDivElement> {
    return fixture<HTMLDivElement>(html`<div>${template}</div>`);
}

function changeInput(root: ParentNode, selector: string, value: string): HTMLInputElement {
    const input = part(root, selector) as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return input;
}

describe('coordinateField', () => {
    it('renders latitude bounds, empty initial value and merges into default location on change', async () => {
        const patches: SuggestionProposal[] = [];
        const root = await mountFields(
            coordinateField('en', 'lat', undefined, (patch) => {
                patches.push(patch);
            }),
        );
        const input = part(root, 'input#lat') as HTMLInputElement;

        expect(input.min).toBe('-90');
        expect(input.max).toBe('90');
        expect(input.value).toBe('');

        changeInput(root, 'input#lat', '44.43');
        expect(patches).toEqual([{ location: { lat: 44.43, lng: 0 } }]);
    });

    it('renders longitude bounds, preserves the other axis and ignores empty or non-finite values', async () => {
        const patches: SuggestionProposal[] = [];
        const root = await mountFields(
            coordinateField('ro', 'lng', { lat: 44.43, lng: 26.1 }, (patch) => {
                patches.push(patch);
            }),
        );
        const input = part(root, 'input#lng') as HTMLInputElement;

        expect(input.min).toBe('-180');
        expect(input.max).toBe('180');
        expect(input.value).toBe('26.1');

        changeInput(root, 'input#lng', '');
        changeInput(root, 'input#lng', '1e309');
        expect(patches).toEqual([]);

        changeInput(root, 'input#lng', '26.15');
        expect(patches).toEqual([{ location: { lat: 44.43, lng: 26.15 } }]);
    });
});

describe('bearingField', () => {
    it('renders an empty bearing and emits numbers or undefined on change', async () => {
        const patches: SuggestionProposal[] = [];
        const root = await mountFields(
            bearingField('en', undefined, (patch) => {
                patches.push(patch);
            }),
        );
        const input = part(root, 'input#bearing') as HTMLInputElement;

        expect(input.min).toBe('0');
        expect(input.max).toBe('360');
        expect(input.value).toBe('');

        changeInput(root, 'input#bearing', '135');
        changeInput(root, 'input#bearing', '');
        changeInput(root, 'input#bearing', '1e309');
        expect(patches).toEqual([{ bearing: 135 }, { bearing: undefined }, { bearing: undefined }]);
    });

    it('renders an initial bearing value', async () => {
        const root = await mountFields(bearingField('ro', 270, vi.fn()));
        const input = part(root, 'input#bearing') as HTMLInputElement;
        expect(input.value).toBe('270');
    });
});

describe('dateFields', () => {
    it('renders empty date fields and emits year, yearEnd and dateText patches', async () => {
        const patches: SuggestionProposal[] = [];
        const root = await mountFields(
            dateFields('en', {}, (patch) => {
                patches.push(patch);
            }),
        );

        expect((part(root, 'input#year') as HTMLInputElement).value).toBe('');
        expect((part(root, 'input#yearEnd') as HTMLInputElement).value).toBe('');
        expect((part(root, 'input#dateText') as HTMLInputElement).value).toBe('');

        changeInput(root, 'input#year', '1920');
        changeInput(root, 'input#year', '');
        changeInput(root, 'input#yearEnd', '1935');
        changeInput(root, 'input#dateText', 'summer 1925');

        expect(patches).toEqual([{ year: 1920 }, { year: undefined }, { yearEnd: 1935 }, { dateText: 'summer 1925' }]);
    });

    it('renders existing date values from the proposal', async () => {
        const root = await mountFields(dateFields('ro', { year: 1910, yearEnd: 1918, dateText: 'c. 1915' }, vi.fn()));

        expect((part(root, 'input#year') as HTMLInputElement).value).toBe('1910');
        expect((part(root, 'input#yearEnd') as HTMLInputElement).value).toBe('1918');
        expect((part(root, 'input#dateText') as HTMLInputElement).value).toBe('c. 1915');
    });
});
