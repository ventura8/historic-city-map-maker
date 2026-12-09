import { describe, expect, it } from 'vitest';

import { extraCategoriesSchema, MAX_EXTRA_CATEGORIES } from '../../src/schemas/poi.js';

/** A merged place's secondary categories (behaviour A242): ids, each once, at most ten. */
describe('extraCategoriesSchema', () => {
    it('happyPath_distinctCategoryIdsAreKept', () => {
        expect(extraCategoriesSchema.parse(['markets', 'churches'])).toEqual(['markets', 'churches']);
    });

    it.each([
        ['a repeated id', ['markets', 'markets']],
        ['more than the limit', Array.from({ length: MAX_EXTRA_CATEGORIES + 1 }, (_, index) => `c${String(index)}`)],
    ])('badPath_%s_isRefused', (_label, ids) => {
        expect(extraCategoriesSchema.safeParse(ids).success).toBe(false);
    });
});
