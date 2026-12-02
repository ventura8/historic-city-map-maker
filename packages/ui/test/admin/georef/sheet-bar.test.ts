/**
 * M20 §24: the georeferencer's sheet bar (`src/admin/georef/sheet-bar.ts`): which sheet of how many, its error against the threshold,
 * Previous and Next as links, Exclude / Include sheet, and List the sheets when the address names a sheet not listed yet.
 */
import { axeViolations } from '@hcm/test-support/axe';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { click, defineImagery, georefPage, georefState } from '../imagery/fixtures.js';
import { cleanup, deep, deepAll, deepText } from '../shell/fake-app.js';

const SHEET = { id: 's0001', name: 'pag-002.tif', excluded: false, errorM: 94, position: 2, total: 144, previous: 's0000', next: 's0002' };

describe('<hcm-georef-page> on one sheet', () => {
    beforeAll(defineImagery);
    afterEach(cleanup);

    it('happyPath_theSheetItsErrorAndItsNeighbours @S-A240-HAPPY-SHEET-GEOREF', async () => {
        const { element, area } = await georefPage(georefState({ sheet: SHEET, thresholdM: 40 }));

        expect(deepText(element)).toContain('Sheet 2 of 144: pag-002.tif');
        expect(deep(element, '[data-sheet-error]').getAttribute('data-sheet-error')).toBe('over');
        const links = deepAll(element, 'a.sheet-link').map((link) => link.getAttribute('href'));
        expect(links).toEqual(['#/georef/job-1966/s0000', '#/georef/job-1966/s0002']);
        click(deep(element, '[data-action="exclude-sheet"]'));
        expect(area.calls).toContain('excludeSheet true');
        expect(await axeViolations(element)).toEqual([]);
    });

    it('happyPath_anExcludedSheetAtTheEndWithinItsLimitOrWithNoPoints', async () => {
        const last = { ...SHEET, excluded: true, errorM: 12, next: null, previous: null };
        const { element, area } = await georefPage(georefState({ sheet: last, thresholdM: 40 }));

        expect(deep(element, '[data-state="sheet-excluded-note"]')).not.toBeNull();
        expect(deep(element, '[data-sheet-error]').getAttribute('data-sheet-error')).toBe('within');
        expect(deepAll(element, 'span.sheet-link[aria-disabled="true"]')).toHaveLength(2);
        click(deep(element, '[data-action="exclude-sheet"]'));
        expect(area.calls).toContain('excludeSheet false');
        const bare = await georefPage(georefState({ sheet: { ...SHEET, errorM: null } }));
        expect(deep(bare.element, '[data-sheet-error]').getAttribute('data-sheet-error')).toBe('none');
    });

    it('badPath_aSheetNotListedOffersListTheSheets @S-A240-BAD-SHEET-GEOREF', async () => {
        const { element, area } = await georefPage(georefState({ sheet: null, sheetMissing: true }));

        expect(deep(element, '[data-state="sheets-missing"]')).not.toBeNull();
        click(deep(element, '[data-action="list-sheets"]'));
        expect(area.calls).toContain('listSheets');
        const whole = await georefPage(georefState());
        expect(deepAll(whole.element, '.sheet-bar')).toHaveLength(0);
    });
});
