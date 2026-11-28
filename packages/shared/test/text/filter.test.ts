import { describe, expect, it } from 'vitest';

import { filterByQuery, foldText, matchesQuery, queryWords } from '../../src/text/filter.js';

describe('the list filter matcher', () => {
    it('folds case and diacritics', () => {
        expect(foldText('  București ȘTEFAN  ')).toBe('bucuresti stefan');
    });

    it('splits the query into folded words', () => {
        expect(queryWords('  KH-9   Iunie ')).toEqual(['kh-9', 'iunie']);
        expect(queryWords('   ')).toEqual([]);
    });

    it('matches "bucuresti" against "București" and a year as a number', () => {
        expect(matchesQuery('bucuresti', ['București 1982'])).toBe(true);
        expect(matchesQuery('1982', ['kh-9', 1982])).toBe(true);
    });

    it('needs every word, ignores missing fields and lets a blank query match', () => {
        expect(matchesQuery('kh-9 1968', ['kh-9', 1982, undefined, null])).toBe(false);
        expect(matchesQuery('', [])).toBe(true);
    });

    it('filters items in their order, every item for a blank query', () => {
        const items = [
            { id: 'kh-9-hexagon-29-iunie-1982', year: 1982 },
            { id: 'corona', year: 1968 },
        ];
        expect(filterByQuery(items, '1982', (item) => [item.id, item.year]).map((item) => item.id)).toEqual(['kh-9-hexagon-29-iunie-1982']);
        expect(filterByQuery(items, ' ', (item) => [item.id])).toHaveLength(2);
        expect(filterByQuery(items, 'nothing', (item) => [item.id])).toEqual([]);
    });
});
