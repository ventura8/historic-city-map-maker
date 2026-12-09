import { expect, it } from 'vitest';

import { legacyInventory } from '../../src/tiles/legacy-inventory.js';

function gaps(...names: string[]): string[] {
    return legacyInventory(names.map((name) => ({ name })));
}

it('reads source coordinates from old sheet names, including primed rows and columns', () => {
    expect(gaps('Plan/Seria 9/A.jpg', 'Plan/Seria 11/C.jpg', 'Plan/Seria 11/A.jpg')).toEqual(['Seria 10', 'Seria 11/B']);
    expect(gaps("Seria 3'/A.jpg", "Seria 1'/A1.jpg", "Seria 1'/C1.jpg")).toEqual(["Seria 2'", "Seria 1'/B1"]);
});

it('counts landmark sheets as present and leaves an unknown column unresolved', () => {
    expect(gaps('Seria 11/A.jpg', 'Seria 11/C.jpg', 'Seria 11/a street.jpg', 'Seria 11/landmark.jpg')).toEqual([]);
    expect(gaps('atlas/r1c1.jpg', 'atlas/r3c2.jpg')).toEqual(['r2']);
    expect(gaps('atlas/r1c1.jpg', 'atlas/legend.jpg')).toEqual([]);
});

it('leaves a sheet lettered outside the series alphabet (no J or Q) unresolved', () => {
    expect(gaps('Seria 11/A.jpg', 'Seria 11/J.jpg', 'Seria 11/C.jpg')).toEqual([]);
    expect(gaps('Seria 11/A.jpg', 'Seria 11/Q1.jpg')).toEqual([]);
});
