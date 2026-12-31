import { render } from 'lit';
import { describe, expect, it, vi } from 'vitest';

import { extraCategoriesField } from '../../../src/admin/pois/poi-extra-categories.js';
import { categoryField, type FieldContext } from '../../../src/admin/pois/poi-fields.js';
import { CATEGORIES, VALUE } from './fixtures.js';

function context(extraCategories?: readonly string[]): FieldContext {
    return {
        locale: 'en',
        value: { ...VALUE, ...(extraCategories === undefined ? {} : { extraCategories }) },
        readOnly: false,
        issues: [],
        left: { has: () => false, leave: vi.fn() },
        edit: vi.fn(),
    };
}

function select(host: HTMLElement): HTMLSelectElement {
    const field = host.querySelector('select');
    if (field === null) {
        throw new Error('Category selector is missing');
    }
    return field;
}

describe('merged place categories', () => {
    it('happyPath_namesKnownCategoriesAndRemovesTheLastExtra', () => {
        const field = context(['parcuri']);
        const host = document.createElement('div');
        render(extraCategoriesField(field, CATEGORIES), host);
        expect(host.textContent).toContain('Parcuri');
        const remove = host.querySelector('button');
        expect(remove?.getAttribute('aria-label')).toContain('Parcuri');
        remove?.click();
        expect(field.edit).toHaveBeenCalledWith({ extraCategories: undefined });
    });

    it.each([
        [['parcuri', 'unknown'], ['unknown']],
        [['parcuri'], undefined],
        [undefined, undefined],
    ])('happyPath_promotingAnExtraToPrimaryRemovesItsDuplicate', (extras, kept) => {
        const field = context(extras);
        const host = document.createElement('div');
        render(categoryField(field, { categories: CATEGORIES, known: true, adding: false, addStarters: vi.fn() }), host);
        select(host).value = 'parcuri';
        select(host).dispatchEvent(new Event('change'));
        expect(field.edit).toHaveBeenCalledWith({ category: 'parcuri', ...(extras === undefined ? {} : { extraCategories: kept }) });
    });
});
