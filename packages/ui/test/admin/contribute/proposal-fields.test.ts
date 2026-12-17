import { render, type TemplateResult } from 'lit';
import { describe, expect, it, vi } from 'vitest';

import { bearingField, coordinateField, dateFields } from '../../../src/admin/contribute/proposal-fields.js';

function show(template: TemplateResult): HTMLDivElement {
    const host = document.createElement('div');
    render(template, host);
    return host;
}

function input(host: HTMLElement, name: string): HTMLInputElement {
    const field = host.querySelector<HTMLInputElement>(`input[name="${name}"]`);
    if (field === null) {
        throw new Error(`Missing proposal field ${name}`);
    }
    return field;
}

function change(field: HTMLInputElement, value: string): void {
    field.value = value;
    field.dispatchEvent(new Event('change'));
}

describe('proposal fields', () => {
    it('updates latitude and preserves the existing longitude', () => {
        const edit = vi.fn();
        const latitude = input(show(coordinateField('en', 'lat', { lat: 44.4, lng: 26.1 }, edit)), 'lat');

        expect(latitude.value).toBe('44.4');
        expect(latitude.min).toBe('-90');
        expect(latitude.max).toBe('90');

        change(latitude, '44.5');

        expect(edit).toHaveBeenCalledExactlyOnceWith({ location: { lat: 44.5, lng: 26.1 } });
    });

    it('ignores a blank longitude and fills in latitude when placing the first coordinate', () => {
        const edit = vi.fn();
        const longitude = input(show(coordinateField('en', 'lng', undefined, edit)), 'lng');

        expect(longitude.value).toBe('');
        expect(longitude.min).toBe('-180');
        expect(longitude.max).toBe('180');

        change(longitude, '');
        expect(edit).not.toHaveBeenCalled();

        change(longitude, '-26.1');
        expect(edit).toHaveBeenCalledExactlyOnceWith({ location: { lat: 0, lng: -26.1 } });
    });

    it('shows zero as a bearing and reports edits and clearing', () => {
        const edit = vi.fn();
        const empty = input(show(bearingField('en', undefined, edit)), 'bearing');
        const bearing = input(show(bearingField('en', 0, edit)), 'bearing');

        expect(empty.value).toBe('');
        expect(bearing.value).toBe('0');

        change(bearing, '135.5');
        change(bearing, '');

        expect(edit.mock.calls).toStrictEqual([[{ bearing: 135.5 }], [{ bearing: undefined }]]);
    });

    it('shows both years and the original date text', () => {
        const edit = vi.fn();
        const host = show(dateFields('en', { year: 1930, yearEnd: 1939, dateText: '1930s' }, edit));

        expect(input(host, 'year').value).toBe('1930');
        expect(input(host, 'yearEnd').value).toBe('1939');
        expect(input(host, 'dateText').value).toBe('1930s');
    });

    it('reports separate patches for each date field', () => {
        const edit = vi.fn();
        const host = show(dateFields('en', {}, edit));
        const year = input(host, 'year');
        const yearEnd = input(host, 'yearEnd');
        const dateText = input(host, 'dateText');

        expect(year.value).toBe('');
        expect(yearEnd.value).toBe('');
        expect(dateText.value).toBe('');

        change(year, '1940');
        change(yearEnd, '1945');
        change(yearEnd, '');
        change(dateText, 'circa 1940');

        expect(edit.mock.calls).toStrictEqual([
            [{ year: 1940 }],
            [{ yearEnd: 1945 }],
            [{ yearEnd: undefined }],
            [{ dateText: 'circa 1940' }],
        ]);
    });
});
