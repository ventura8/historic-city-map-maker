import { describe, expect, it } from 'vitest';

import { contrastRatio, inkOn } from '../../src/theme/contrast.js';

describe('inkOn', () => {
    it.each([
        ['#8B5E3C', '#ffffff'],
        ['#1B5E20', '#ffffff'],
        ['#F2C94C', '#000000'],
        ['#ffffff', '#000000'],
        ['#000000', '#ffffff'],
    ])('happyPath_on_%s_theInkIs_%s', (colour, ink) => {
        expect(inkOn(colour)).toBe(ink);
    });

    it('happyPath_everyGreyGetsAnInkOfAtLeast4_5To1', () => {
        for (let grey = 0; grey < 256; grey += 1) {
            const colour = `#${grey.toString(16).padStart(2, '0').repeat(3)}`;
            expect(contrastRatio(inkOn(colour), colour)).toBeGreaterThanOrEqual(4.5);
        }
    });

    it('badPath_noColourHasNoInk', () => {
        expect(inkOn(undefined)).toBeUndefined();
    });
});
