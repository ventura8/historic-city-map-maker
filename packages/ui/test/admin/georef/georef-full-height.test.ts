import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';

import { button, click, defineImagery, georefPage, georefState } from '../imagery/fixtures.js';
import { cleanup, deep, updated } from '../shell/fake-app.js';

/** The scan's view height in the page (the pane's own row, without the map's list, the turn buttons and the notes). */
function viewHeight(element: HTMLElement): number {
    return deep(element, 'hcm-scan-viewer').getBoundingClientRect().height;
}

describe('<hcm-georef-page>: the panes height (2026-12-03)', () => {
    beforeAll(defineImagery);
    afterEach(async () => {
        cleanup();
        await page.viewport(1280, 900);
    });

    it('happyPath_theFullWindowGivesTheScanSevenTenthsOfA1455x748Window @S-A122-HAPPY-GEOREF-FULL-HEIGHT', async () => {
        await page.viewport(1455, 748);
        const { element } = await georefPage(georefState());

        click(button(element, 'Full screen'));
        // The test browser refuses its full screen to a scripted click: the page fills the window instead.
        await new Promise((resolve) => setTimeout(resolve, 0));
        await updated(element);
        await new Promise((resolve) => requestAnimationFrame(resolve));

        expect(deep(element, '.page').hasAttribute('data-full')).toBe(true);
        expect(viewHeight(element)).toBeGreaterThanOrEqual(Math.max(450, 0.7 * 748) - 1);
    });

    it('badPath_outsideTheFullWindowTheScanKeepsItsFloor @S-A122-BAD-GEOREF-FULL-HEIGHT-SMALL', async () => {
        await page.viewport(1455, 748);
        const { element } = await georefPage(georefState());

        expect(deep(element, '.page').hasAttribute('data-full')).toBe(false);
        expect(viewHeight(element)).toBeGreaterThanOrEqual(Math.min(0.6 * 748, 600) - 1);
    });
});
