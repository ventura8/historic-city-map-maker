import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { liveSections, liveStyles, type LiveContext } from '../../../src/admin/crashes/statistics-live.js';
import { statisticsLiveStyles } from '../../../src/admin/crashes/statistics-live-styles.js';
import { cleanup, deep, deepAll, deepText, defineAll, mount } from '../shell/fake-app.js';
import { crashesState } from './fixtures.js';
import { NUMBERS, statistics } from './statistics-fixtures.js';

function liveContext(): LiveContext {
    return {
        projectId: 'demo-hcm',
        authDomain: '',
        intents: null,
        order: () => ['names', 'area', 'create'],
        stepName: (step) => step,
        wizardName: (wizard) => wizard,
        groupUrl: (groupId) => `https://console.cloud.google.com/errors/detail/${groupId}?project=demo-hcm`,
    };
}

/** Direct unit tests for the lazily loaded Statistics live sections chunk (`statistics-live.ts`). */
describe('statistics-live', () => {
    beforeAll(defineAll);
    afterEach(cleanup);

    it('happyPath_exposesTheLiveSectionStyles', () => {
        expect(liveStyles).toBe(statisticsLiveStyles);
        expect(liveStyles.cssText.length).toBeGreaterThan(0);
    });

    it('happyPath_rendersBothNumbersAndErrorGroupsSections', async () => {
        const view = crashesState({ statistics: statistics({ status: 'ready', numbers: NUMBERS }) });
        const host = await mount<HTMLElement>(liveSections('en', view, liveContext()));

        expect(deepAll(host, '[data-statistics-numbers]')).toHaveLength(1);
        expect(deepText(deep(host, '[data-statistics-visitors]'))).toBe('1,234');
        expect(deepAll(host, '[data-statistics-crashes]')).toHaveLength(1);
        expect(deepAll(deep(host, '[data-statistics-crashes]'), 'a.external').map((link) => link.getAttribute('href'))).toEqual([
            'https://console.cloud.google.com/errors/detail/g1?project=demo-hcm',
            'https://console.cloud.google.com/errors/detail/g2?project=demo-hcm',
        ]);
    });

    it('badPath_rendersProblemAndEmptyErrorGroupsWhenUnavailable', async () => {
        const view = crashesState({
            status: 'ready',
            groups: [],
            statistics: statistics({ status: 'error', problem: 'notSetUp' }),
        });
        const host = await mount<HTMLElement>(liveSections('ro', view, liveContext()));

        expect(deep(host, '[data-statistics-problem]').dataset['statisticsProblem']).toBe('notSetUp');
        expect(deepAll(host, '[data-statistics-crashes] a.external')).toEqual([]);
    });
});
