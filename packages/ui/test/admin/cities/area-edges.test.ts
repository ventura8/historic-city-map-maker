/** The New city keyboard fields keep partial bounds until all four edges are present. */
import { describe, expect, it } from 'vitest';

import { completeBounds, EDGES, nextDraft } from '../../../src/admin/cities/area-edges.js';

const bounds = { west: -1.5, south: -2, east: 0, north: 3 };

describe('the New city area fields', () => {
    it('adds a decimal edge to a partial draft', () => {
        expect(nextDraft({ north: 3 }, 'west', '-1.5')).toEqual({ west: -1.5, north: 3 });
    });

    it('replaces an edge without changing the original draft', () => {
        const draft = { ...bounds };

        expect(nextDraft(draft, 'east', '1.25')).toEqual({ ...bounds, east: 1.25 });
        expect(draft).toEqual(bounds);
    });

    it.each(['', 'abc', 'Infinity'])('removes only the edited edge for input %j', (input) => {
        expect(nextDraft(bounds, 'west', input)).toEqual({ south: -2, east: 0, north: 3 });
    });

    it.each(EDGES)('returns null when the %s edge is missing', (edge) => {
        expect(completeBounds(nextDraft(bounds, edge, ''))).toBeNull();
    });

    it('returns the bounds when all edges are present, including zero', () => {
        expect(completeBounds(bounds)).toEqual(bounds);
    });
});
