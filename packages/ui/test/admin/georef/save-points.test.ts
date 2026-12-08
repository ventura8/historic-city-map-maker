/**
 * 2026-12-08: **Save points** keeps the pairs of a version waiting for points without starting a run; a published version,
 * a series sheet or an unchanged page offers no such save.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { button, click, defineImagery, georefPage, georefState, georefVersion } from '../imagery/fixtures.js';
import { cleanup, deepAll } from '../shell/fake-app.js';

function savePoints(element: HTMLElement): HTMLElement | undefined {
    return deepAll(element, 'hcm-button').find((found) => found.textContent.includes('Save points'));
}

describe('<hcm-georef-page>: Save points', () => {
    beforeAll(defineImagery);
    afterEach(cleanup);

    it('happyPath_aWaitingVersionSavesItsPointsWithoutARun @S-A16-HAPPY-SAVE-POINTS', async () => {
        const { element, area } = await georefPage(georefState({ dirty: true }));

        click(button(element, 'Save points'));

        expect(area.named('savePoints')).toEqual(['savePoints']);
    });

    it('badPath_noSavePointsForAPublishedVersionAndOffWhileUnchanged @S-A16-BAD-SAVE-POINTS-TOO-FEW', async () => {
        const published = await georefPage(georefState({ dirty: true, version: georefVersion({ state: 'published' }) }));
        expect(savePoints(published.element)).toBeUndefined();
        cleanup();

        const unchanged = await georefPage(georefState({ dirty: false }));
        expect(savePoints(unchanged.element)?.hasAttribute('disabled')).toBe(true);
    });
});
