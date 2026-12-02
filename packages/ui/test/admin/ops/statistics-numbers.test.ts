import type { WizardId } from '@hcm/shared/funnels';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type {
    CrashesIntentsPort,
    StatisticsDaysPort,
    StatisticsProblemPort,
    StatisticsViewState,
} from '../../../src/admin/crashes/crashes-port.js';
import { numbersSection, type NumbersContext } from '../../../src/admin/crashes/statistics-numbers.js';
import { cleanup, deep, deepAll, deepText, defineAll, mount } from '../shell/fake-app.js';
import { NUMBERS, statistics } from './statistics-fixtures.js';

function makeIntents(): CrashesIntentsPort {
    return {
        setPeriod: vi.fn(),
        more: vi.fn(() => Promise.resolve()),
        retry: vi.fn(),
        select: vi.fn(),
        showNumbers: vi.fn(),
        setStatisticsDays: vi.fn(),
        refreshStatistics: vi.fn(),
    };
}

function makeContext(state: StatisticsViewState, overrides: Partial<Omit<NumbersContext, 'state'>> = {}): NumbersContext {
    return {
        locale: 'en',
        projectId: 'demo-hcm',
        authDomain: 'demo-hcm.firebaseapp.com',
        state,
        intents: makeIntents(),
        order: () => ['names', 'area'],
        stepName: (step: string) => step,
        wizardName: (wizard: WizardId) => wizard,
        ...overrides,
    };
}

describe('statistics-numbers', () => {
    beforeAll(defineAll);
    afterEach(cleanup);

    it('happyPath_idleStateShowsConsentNoteAndDispatchesShowAndDays', async () => {
        const intents = makeIntents();
        const root = await mount<HTMLElement>(numbersSection(makeContext(statistics({ days: 28, status: 'idle' }), { intents })));

        expect(deep(root, 'hcm-consent-note').getAttribute('scope')).toBe('analyticsRead');
        expect(deepAll(root, '[data-statistics-loading], [data-statistics-problem], [data-statistics-visitors]')).toEqual([]);

        deep(root, 'hcm-button').click();
        deep(root, 'hcm-segmented-button').dispatchEvent(new CustomEvent('hcm-change', { detail: { value: '7' } }));

        expect(intents.showNumbers).toHaveBeenCalledTimes(1);
        expect(intents.setStatisticsDays).toHaveBeenCalledWith(7 satisfies StatisticsDaysPort);
    });

    it('happyPath_controlsIgnoreClicksWhenIntentsAreNull', async () => {
        const idle = await mount<HTMLElement>(numbersSection(makeContext(statistics({ status: 'idle' }), { intents: null })));
        deep(idle, 'hcm-button').click();
        deep(idle, 'hcm-segmented-button').dispatchEvent(new CustomEvent('hcm-change', { detail: { value: '90' } }));

        const ready = await mount<HTMLElement>(
            numbersSection(makeContext(statistics({ status: 'ready', numbers: NUMBERS }), { intents: null })),
        );
        deep(ready, 'hcm-button').click();
        expect(deepAll(ready, '[data-statistics-visitors]')).toHaveLength(1);
    });

    it('happyPath_loadingStateShowsSkeletonAndDisablesAction', async () => {
        const root = await mount<HTMLElement>(numbersSection(makeContext(statistics({ status: 'loading' }))));

        const loading = deep(root, '[data-statistics-loading]');
        expect(loading.getAttribute('role')).toBe('status');
        expect(deepAll(loading, '.skeleton.stat')).toHaveLength(4);
        expect(deepAll(loading, '.skeleton.block')).toHaveLength(3);
        expect(deep(root, 'hcm-button').hasAttribute('disabled')).toBe(true);
    });

    it('happyPath_readyStateRendersOverviewAppsBarsFunnelsAndRefreshes', async () => {
        const intents = makeIntents();
        const root = await mount<HTMLElement>(
            numbersSection(makeContext(statistics({ days: 90, status: 'ready', numbers: NUMBERS }), { intents })),
        );

        expect(deepAll(root, 'hcm-consent-note')).toEqual([]);
        expect(deepText(deep(root, '[data-statistics-visitors]'))).toBe('1,234');
        expect(deepAll(root, '[data-surface="start"]')).toHaveLength(1);
        expect(deepAll(root, '[data-statistics-pending]')).toEqual([]);

        deep(root, 'hcm-button').click();
        expect(intents.refreshStatistics).toHaveBeenCalledTimes(1);
    });

    it('happyPath_readyWithZeroVisitorsOrNullNumbersHandlesEdgeCases', async () => {
        const zero = await mount<HTMLElement>(
            numbersSection(makeContext(statistics({ status: 'ready', numbers: { ...NUMBERS, visitors: 0, sessions: 5 } }))),
        );
        expect(deepText(deep(zero, '.stats'))).toMatch(/Visits per visitor ?0/);

        const missing = await mount<HTMLElement>(numbersSection(makeContext(statistics({ status: 'ready', numbers: null }))));
        expect(deepAll(missing, '[data-statistics-visitors], [data-statistics-loading], [data-statistics-problem]')).toEqual([]);
    });

    it.each([
        ['notRegistered', ['#/setup/analytics']],
        ['notReady', []],
        ['noData', []],
    ] as const)('happyPath_pendingReason_%s_rendersStatusAndOptionalFixLink', async (reason, expectedLinks) => {
        const numbers = { ...NUMBERS, pending: { reason, names: ['app_surface'] } };
        const root = await mount<HTMLElement>(numbersSection(makeContext(statistics({ status: 'ready', numbers }))));

        expect(deep(root, '[data-statistics-pending]').dataset['statisticsPending']).toBe(reason);
        expect(deepAll(root, 'p > a').map((link) => link.getAttribute('href'))).toEqual(expectedLinks);
    });

    it.each<[StatisticsProblemPort | null, StatisticsProblemPort, readonly string[]]>([
        [
            'apiDisabled',
            'apiDisabled',
            ['#/setup', 'https://console.cloud.google.com/apis/library/analyticsdata.googleapis.com?project=demo-hcm'],
        ],
        ['noProperty', 'noProperty', ['#/setup/analytics']],
        ['refused', 'refused', ['https://analytics.google.com/analytics/web/']],
        ['notSetUp', 'notSetUp', ['#/setup/analytics']],
        ['noAccess', 'noAccess', ['https://analytics.google.com/analytics/web/']],
        ['consent', 'consent', []],
        ['popupBlocked', 'popupBlocked', []],
        ['wrongAccount', 'wrongAccount', []],
        ['unavailable', 'unavailable', []],
        ['blocked', 'blocked', []],
        [null, 'unavailable', []],
    ])('badPath_problem_%s_rendersAlertAndFixLinks', async (problem, expectedCode, expectedLinks) => {
        const root = await mount<HTMLElement>(numbersSection(makeContext(statistics({ status: 'error', problem }))));

        expect(deep(root, '[data-statistics-problem]').dataset['statisticsProblem']).toBe(expectedCode);
        expect(deepAll(root, 'a').map((link) => link.getAttribute('href'))).toEqual(expectedLinks);
    });

    it('badPath_serverProblemRendersNoticeMessageWithoutFixSuffix', async () => {
        const state = statistics({ status: 'error', problem: 'server', notice: { key: 'apiError.city.notProjectOwner' } });
        const root = await mount<HTMLElement>(numbersSection(makeContext(state, { locale: 'ro' })));

        expect(deep(root, '[data-statistics-problem]').dataset['statisticsProblem']).toBe('server');
        expect(deepText(deep(root, '[data-statistics-problem]'))).toContain('proprietarul proiectului');
        expect(deepAll(root, 'a')).toEqual([]);
    });
});
