import { describe, expect, it } from 'vitest';

import { compareNewestFirst } from '../src/newest-first.js';

describe('compareNewestFirst', () => {
    it('uses date, then year, then range end, with alphabetical ties and undated names last', () => {
        const rows = [
            { label: 'Zulu' },
            { label: 'Year', year: 1970, yearEnd: 2000 },
            { label: 'Atlas' },
            { label: 'B', yearEnd: 1980 },
            { label: 'Photo', date: '1970-12-01', year: 1990 },
            { label: 'A', year: 1980 },
        ];
        expect(rows.toSorted(compareNewestFirst).map((row) => row.label)).toEqual(['A', 'B', 'Photo', 'Year', 'Atlas', 'Zulu']);
        expect(compareNewestFirst({ year: 1970, month: 12, day: 3 }, { date: '1970-12-02' })).toBeLessThan(0);
        expect(compareNewestFirst({ title: { en: 'Map' } }, { label: { ro: 'Map' } })).toBe(0);
        expect([1970, 2000].toSorted(compareNewestFirst)).toEqual([2000, 1970]);
    });
});
