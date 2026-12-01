import { afterEach, describe, expect, it } from 'vitest';

import type { HcmTimeline } from '../../src/viewer/hcm-timeline.js';
import { timelineStops } from '../../src/viewer/timeline-model.js';
import { recordEvents, shadowQueryAll } from './doubles.js';
import { press, settled, timeline } from './timeline-harness.js';

// The owner, 2026-12-01: the live timeline ran 2026, 1965 ... 1770 left to right with "Azi" at the right, 2026 over 1965.
const UNSORTED = [2026, 1965, 1770, 1964, 1957, 1781].map((year) => ({ year }));

interface Label {
    readonly text: string;
    readonly left: number;
    readonly right: number;
}

function shownLabels(element: HcmTimeline): readonly Label[] {
    return shadowQueryAll(element, '.stop .label')
        .filter((label) => getComputedStyle(label).visibility !== 'hidden')
        .map((label) => {
            const box = label.getBoundingClientRect();
            return { text: label.textContent, left: box.left, right: box.right };
        });
}

async function axis(dir: 'ltr' | 'rtl'): Promise<HcmTimeline> {
    const element = await timeline({ stops: timelineStops(UNSORTED), value: 1957, locale: 'en' }, { inline: 600, block: 300 });
    element.dir = dir;
    await settled(element);
    return element;
}

describe('<hcm-timeline> axis', () => {
    afterEach(() => {
        document.body.replaceChildren();
    });

    it('happyPath_leftToRightTheYearsAscendToToday', async () => {
        const labels = shownLabels(await axis('ltr'));

        expect(labels.map((label) => label.text)).toEqual(['1770', '1781', '1964', '1965', '2026', 'Today']);
        labels.slice(1).forEach((label, at) => {
            expect(label.left).toBeGreaterThanOrEqual((labels[at]?.right ?? 0) + 1);
        });
    });

    it('happyPath_rightToLeftTheAxisMirrorsWithTodayOnTheLeft', async () => {
        const labels = shownLabels(await axis('rtl'));

        expect(labels.map((label) => label.text)).toEqual(['1770', '1781', '1964', '1965', '2026', 'Today']);
        labels.slice(1).forEach((label, at) => {
            expect(label.right).toBeLessThanOrEqual((labels[at]?.left ?? 0) - 1);
        });
    });

    it('badPath_unsortedYearsStillStepLaterWithTheReadingDirection', async () => {
        const ltr = await axis('ltr');
        const ltrEvents = recordEvents(ltr, 'hcm-year-change');
        press(ltr, 'ArrowRight');
        document.body.replaceChildren();
        const rtl = await axis('rtl');
        const rtlEvents = recordEvents(rtl, 'hcm-year-change');
        press(rtl, 'ArrowLeft');

        expect(ltrEvents.map((event) => event.detail)).toEqual([{ year: 1964 }]);
        expect(rtlEvents.map((event) => event.detail)).toEqual([{ year: 1964 }]);
    });
});
