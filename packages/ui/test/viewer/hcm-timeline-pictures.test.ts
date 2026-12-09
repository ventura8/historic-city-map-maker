import { afterEach, describe, expect, it } from 'vitest';

import { HCM_TIMELINE_TAG, defineHcmTimeline, type HcmTimeline } from '../../src/viewer/hcm-timeline.js';
import { mountElement, shadowQuery, shadowQueryAll } from './doubles.js';

/** A year with only map pictures (no layer) carries a hollow, labelled mark; a layer year does not. */
async function timeline(properties: Partial<HcmTimeline> = {}): Promise<HcmTimeline> {
    defineHcmTimeline();
    const element = await mountElement<HcmTimeline>(HCM_TIMELINE_TAG, {
        stops: [1950, 1966, null],
        value: 1966,
        locale: 'en',
        pictureOnly: new Set([1950]),
        ...properties,
    });
    element.style.inlineSize = '400px';
    await element.updateComplete;
    return element;
}

describe('<hcm-timeline> picture-only years', () => {
    afterEach(() => {
        document.body.replaceChildren();
    });

    it('happyPath_aPictureOnlyYearHasALabelledMarkAndTheSliderSaysIt', async () => {
        const element = await timeline({ value: 1950 });

        const marks = shadowQueryAll(element, '.stop .pictures-mark');
        expect(marks).toHaveLength(1);
        expect(marks[0]?.getAttribute('aria-label')).toBe('only pictures, no layer');
        expect(shadowQuery(element, '.thumb').getAttribute('aria-valuetext')).toBe('Year 1950, only pictures, no layer');
    });

    it('happyPath_theLabelFollowsTheLocale', async () => {
        const element = await timeline({ locale: 'ro' });

        expect(shadowQuery(element, '.pictures-mark').getAttribute('aria-label')).toBe('doar imagini de hartă, fără strat');
    });

    it('badPath_layerYearsAndTodayHaveNoMark', async () => {
        const element = await timeline({ pictureOnly: new Set() });

        expect(shadowQueryAll(element, '.pictures-mark')).toHaveLength(0);
        expect(shadowQuery(element, '.thumb').getAttribute('aria-valuetext')).toBe('Year 1966');
    });
});
