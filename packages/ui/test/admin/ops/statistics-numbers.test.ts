import type { WizardId } from '@hcm/shared/funnels';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type {
    CrashesIntentsPort,
    StatisticsPendingPort,
    StatisticsProblemPort,
    StatisticsViewState,
} from '../../../src/admin/crashes/crashes-port.js';
import { type NumbersContext, numbersSection } from '../../../src/admin/crashes/statistics-numbers.js';
import { contentText } from '../../../src/admin/shell/text.js';
import { cleanup, deep, deepAll, deepText, defineAll, mount } from '../shell/fake-app.js';
import { NUMBERS, statistics } from './statistics-fixtures.js';

function fakeIntents(): CrashesIntentsPort {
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

function makeContext(state: Partial<StatisticsViewState> = {}, overrides: Partial<Omit<NumbersContext, 'state'>> = {}): NumbersContext {
    return {
        locale: 'en',
        projectId: 'demo-hcm',
        authDomain: 'demo-hcm.firebaseapp.com',
        state: statistics(state),
        intents: fakeIntents(),
        order: (wizard: WizardId) => (wizard === 'new_city' ? ['names', 'area'] : []),
        stepName: (step: string) => step,
        wizardName: (wizard: WizardId) => wizard,
        ...overrides,
    };
}

describe('numbersSection', () => {
    beforeAll(defineAll);
    afterEach(cleanup);

    it('happyPath_idleRendersConsentNoteAndForwardsControls', async () => {
        const intents = fakeIntents();
        const root = await mount<HTMLElement>(numbersSection(makeContext({ status: 'idle', days: 7 }, { intents })));

        expect(deep(root, 'hcm-consent-note').getAttribute('scope')).toBe('analyticsRead');
        expect(deepAll(root, '[data-statistics-loading]')).toEqual([]);
        expect(deepAll(root, '[data-statistics-problem]')).toEqual([]);

        deep(root, 'hcm-button').click();
        deep(root, 'hcm-segmented-button').dispatchEvent(new CustomEvent('hcm-change', { detail: { value: '90' } }));

        expect(intents.showNumbers).toHaveBeenCalledTimes(1);
        expect(intents.setStatisticsDays).toHaveBeenCalledWith(90);
    });

    it('happyPath_loadingRendersSkeletonAndDisablesActionButton', async () => {
        const root = await mount<HTMLElement>(numbersSection(makeContext({ status: 'loading' })));

        expect(deepAll(root, '[data-statistics-loading]')).toHaveLength(1);
        expect(deep(root, 'hcm-button').hasAttribute('disabled')).toBe(true);
    });

    it('happyPath_readyRendersOverviewAppsBarsFunnelsAndRefreshes', async () => {
        const intents = fakeIntents();
        const root = await mount<HTMLElement>(numbersSection(makeContext({ status: 'ready', numbers: NUMBERS }, { intents })));

        expect(deepAll(root, 'hcm-consent-note')).toEqual([]);
        expect(deepText(deep(root, '[data-statistics-visitors]'))).toBe('1,234');
        expect(deepText(root)).toContain('Romania');
        expect(deepAll(root, '[data-surface="start"]')).toHaveLength(1);

        deep(root, 'hcm-button').click();
        expect(intents.refreshStatistics).toHaveBeenCalledTimes(1);
    });

    it('happyPath_readyWithZeroVisitorsAndNullNumbers', async () => {
        const zeroRoot = await mount<HTMLElement>(
            numbersSection(makeContext({ status: 'ready', numbers: { ...NUMBERS, visitors: 0, sessions: 0 } })),
        );
        expect(deepText(deep(zeroRoot, '[data-statistics-visitors]'))).toBe('0');

        const emptyRoot = await mount<HTMLElement>(numbersSection(makeContext({ status: 'ready', numbers: null })));
        expect(deepAll(emptyRoot, '[data-statistics-visitors]')).toEqual([]);
    });

    it('happyPath_controlsIgnoreClicksWhenIntentsAreNull', async () => {
        const idleRoot = await mount<HTMLElement>(numbersSection(makeContext({ status: 'idle' }, { intents: null })));
        deep(idleRoot, 'hcm-button').click();
        deep(idleRoot, 'hcm-segmented-button').dispatchEvent(new CustomEvent('hcm-change', { detail: { value: '28' } }));

        const readyRoot = await mount<HTMLElement>(numbersSection(makeContext({ status: 'ready', numbers: NUMBERS }, { intents: null })));
        deep(readyRoot, 'hcm-button').click();

        expect(deepAll(readyRoot, '[data-statistics-visitors]')).toHaveLength(1);
    });

    it.each<[StatisticsPendingPort['reason'], number]>([
        ['notRegistered', 1],
        ['notReady', 0],
        ['noData', 0],
    ])('happyPath_pendingBannerRendersFor_%s', async (reason, expectedLinks) => {
        const pending: StatisticsPendingPort = { reason, names: ['hcm_surface'] };
        const root = await mount<HTMLElement>(numbersSection(makeContext({ status: 'ready', numbers: { ...NUMBERS, pending } })));

        expect(deep(root, '[data-statistics-pending]').dataset['statisticsPending']).toBe(reason);
        expect(deepAll(root, 'a[href="#/setup/analytics"]')).toHaveLength(expectedLinks);
    });

    it.each<[StatisticsProblemPort, number]>([
        ['apiDisabled', 2],
        ['noProperty', 1],
        ['refused', 1],
        ['notSetUp', 1],
        ['noAccess', 1],
        ['consent', 0],
        ['popupBlocked', 0],
        ['wrongAccount', 0],
        ['unavailable', 0],
        ['blocked', 0],
    ])('badPath_problemRendersMessageAndLinksFor_%s', async (problem, expectedLinks) => {
        const root = await mount<HTMLElement>(numbersSection(makeContext({ status: 'error', problem })));

        expect(deep(root, '[data-statistics-problem]').dataset['statisticsProblem']).toBe(problem);
        expect(deepAll(root, 'a')).toHaveLength(expectedLinks);
    });

    it('badPath_serverProblemUsesNoticeAndNullProblemFallsBackToUnavailable', async () => {
        const noticeKey = 'adminContent.statistics.problem.unavailable' as const;
        const serverRoot = await mount<HTMLElement>(
            numbersSection(makeContext({ status: 'error', problem: 'server', notice: { key: noticeKey } })),
        );
        expect(deep(serverRoot, '[data-statistics-problem]').dataset['statisticsProblem']).toBe('server');
        expect(deepText(deep(serverRoot, '[data-statistics-problem]'))).toContain(contentText('en', noticeKey));
        expect(deepAll(serverRoot, 'a')).toEqual([]);

        const nullRoot = await mount<HTMLElement>(numbersSection(makeContext({ status: 'error', problem: null })));
        expect(deep(nullRoot, '[data-statistics-problem]').dataset['statisticsProblem']).toBe('unavailable');
    });
});
