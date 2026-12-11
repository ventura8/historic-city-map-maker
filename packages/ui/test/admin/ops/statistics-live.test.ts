import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { liveSections, liveStyles, type LiveContext } from '../../../src/admin/crashes/statistics-live.js';
import { statisticsLiveStyles } from '../../../src/admin/crashes/statistics-live-styles.js';
import { cleanup, deep, deepAll, deepText, defineAll, mount } from '../shell/fake-app.js';
import { crashesState } from './fixtures.js';
import { NUMBERS, statistics } from './statistics-fixtures.js';

function liveContext(overrides: Partial<LiveContext> = {}): LiveContext {
    return {
        projectId: 'demo-hcm',
        authDomain: '',
        intents: null,
        order: () => ['names', 'area'],
        stepName: (step) => step,
        wizardName: (wizard) => wizard,
        groupUrl: (groupId) => `#/crashes/group/${groupId}`,
        ...overrides,
    };
}

describe('statistics-live', () => {
    beforeAll(defineAll);
    afterEach(cleanup);

    it('reExportsTheLiveSectionsStylesheet', () => {
        expect(liveStyles).toBe(statisticsLiveStyles);
    });

    it('rendersBothNumbersAndCrashesSections', async () => {
        const view = crashesState({
            statistics: statistics({ status: 'ready', numbers: NUMBERS }),
        });
        const host = await mount<HTMLElement>(liveSections('en', view, liveContext()));

        expect(deepAll(host, '[data-statistics-numbers]')).toHaveLength(1);
        expect(deepAll(host, '[data-statistics-crashes]')).toHaveLength(1);
        expect(deepText(deep(host, '[data-statistics-visitors]'))).toBe('1,234');
    });

    it('rendersIdleStateWithoutNumbers', async () => {
        const host = await mount<HTMLElement>(liveSections('ro', crashesState({}), liveContext()));

        expect(deepAll(host, '[data-statistics-numbers]')).toHaveLength(1);
        expect(deepAll(host, '[data-statistics-crashes]')).toHaveLength(1);
    });
});
