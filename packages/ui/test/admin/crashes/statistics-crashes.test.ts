/**
 * The Statistics view's errors section (`packages/ui/src/admin/crashes/statistics-crashes.ts`):
 * cause titles, full-text disclosure, the 10-item cap, the 90-day retention note, loading, empty and error states.
 */
import { html, type TemplateResult } from 'lit';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { CrashesIntentsPort, CrashesViewState, CrashGroupPort } from '../../../src/admin/crashes/crashes-port.js';
import { causeTitle, crashesSection } from '../../../src/admin/crashes/statistics-crashes.js';
import { cleanup, deep, deepAll, deepText, defineAll, mount } from '../shell/fake-app.js';

function makeGroup(overrides: Partial<CrashGroupPort> = {}): CrashGroupPort {
    return {
        groupId: 'grp-1',
        message: 'TypeError: failed to load layer',
        service: 'viewer',
        count: 14,
        firstSeen: '2026-11-10T08:00:00Z',
        lastSeen: '2026-11-12T10:30:00Z',
        resolution: 'OPEN',
        ...overrides,
    };
}

function makeView(overrides: Partial<CrashesViewState> = {}): CrashesViewState {
    return {
        period: 168,
        status: 'ready',
        groups: [],
        nextPageToken: null,
        loadingMore: false,
        failure: null,
        apiDisabled: false,
        selected: null,
        statistics: {
            days: 28,
            status: 'ready',
            problem: null,
            notice: null,
            numbers: null,
        },
        ...overrides,
    };
}

function makeIntents(retry = vi.fn()): CrashesIntentsPort {
    return {
        setPeriod: vi.fn(),
        more: vi.fn(() => Promise.resolve()),
        retry,
        select: vi.fn(),
        showNumbers: vi.fn(),
        setStatisticsDays: vi.fn(),
        refreshStatistics: vi.fn(),
    };
}

function groupUrl(groupId: string): string {
    return `https://console.cloud.google.com/errors/detail/${groupId}`;
}

async function render(template: TemplateResult): Promise<HTMLElement> {
    return mount<HTMLElement>(html`<div class="slot">${template}</div>`, 800);
}

describe('causeTitle', () => {
    it('happyPath_keepsShortFirstLineAndTrimsWhitespace', () => {
        expect(causeTitle('  TypeError: map failed  \nsecond line')).toBe('TypeError: map failed');
    });

    it('happyPath_truncatesLinesLongerThanTheTitleLimitWithEllipsis', () => {
        const longLine = `${'a'.repeat(118)}  extra text beyond the limit`;
        const result = causeTitle(longLine);

        expect(result.endsWith('…')).toBe(true);
        expect(result.length).toBeLessThanOrEqual(120);
        expect(result).toBe(`${'a'.repeat(118)}…`);
    });
});

describe('crashesSection', () => {
    beforeAll(defineAll);
    afterEach(cleanup);

    it('happyPath_rendersCardsWithFullTextOnlyWhenNeededAndCapsAtTen', async () => {
        const longMessage = `${'x'.repeat(130)}\nmore detail`;
        const groups: CrashGroupPort[] = [
            makeGroup({ groupId: 'short-1', message: 'Short error', version: '2.0.0', count: 5 }),
            makeGroup({ groupId: 'long-2', message: longMessage, count: 1200 }),
            ...Array.from({ length: 10 }, (_, index) => makeGroup({ groupId: `extra-${String(index)}`, message: `Err ${String(index)}` })),
        ];
        const element = await render(crashesSection('en', makeView({ groups }), makeIntents(), groupUrl));

        const items = deepAll(element, 'li.error-item');
        expect(items).toHaveLength(10);

        const first = items[0] ?? element;
        expect(deepText(first)).toContain('Short error');
        expect(deepText(first)).toContain('Reports: 5');
        expect(deepText(first)).toContain('release 2.0.0');
        expect(deepAll(first, 'details.more')).toHaveLength(0);
        const link = deep(first, 'a.external');
        expect(link.getAttribute('href')).toBe('https://console.cloud.google.com/errors/detail/short-1');
        expect(link.getAttribute('target')).toBe('_blank');
        expect(link.getAttribute('rel')).toBe('noopener noreferrer');

        const second = items[1] ?? element;
        expect(deepText(second)).toContain('release —');
        expect(deep(second, 'details.more summary').textContent).toContain('Show the full text');
        expect(deep(second, 'details.more pre.cause').textContent).toBe(longMessage);
        expect(deepText(element)).not.toContain('Error Reporting keeps 30 days');
    });

    it('happyPath_ninetyDayPeriodShowsRetentionNoteAndEmptyState', async () => {
        const view = makeView({
            groups: [],
            statistics: { days: 90, status: 'ready', problem: null, notice: null, numbers: null },
        });
        const element = await render(crashesSection('en', view, makeIntents(), groupUrl));

        expect(deepText(element)).toContain('Error Reporting keeps 30 days: the last 30 days are shown.');
        expect(deepText(element)).toContain('No errors reported in this period.');
    });

    it('happyPath_loadingWithNoGroupsShowsLoadingIndicator', async () => {
        const element = await render(crashesSection('en', makeView({ status: 'loading', groups: [] }), makeIntents(), groupUrl));

        expect(deepAll(element, 'li.error-item')).toHaveLength(0);
        expect(deepText(element)).not.toContain('No errors reported in this period.');
    });

    it('badPath_errorStateRendersAlertAndRetriesWhenClicked', async () => {
        const retry = vi.fn();
        const view = makeView({
            status: 'error',
            apiDisabled: false,
            failure: { key: 'apiError.unavailable' },
        });
        const element = await render(crashesSection('en', view, makeIntents(retry), groupUrl));

        expect(deepAll(element, '[role="alert"]')).toHaveLength(1);
        expect(deepAll(element, 'a[href="#/setup/analytics"]')).toHaveLength(0);
        deep(element, 'hcm-button').click();
        expect(retry).toHaveBeenCalledTimes(1);
    });

    it('badPath_disabledApiLinksAnalyticsSetupAndHandlesNullIntents', async () => {
        const view = makeView({
            status: 'error',
            apiDisabled: true,
            failure: { key: 'apiError.cloud.apiDisabled', params: { api: 'clouderrorreporting.googleapis.com' } },
        });
        const element = await render(crashesSection('en', view, null, groupUrl));

        expect(deepText(element)).toContain('Error Reporting is not enabled in the project.');
        expect(deep(element, 'a[href="#/setup/analytics"]').textContent).toContain('Open the analytics setup');
        deep(element, 'hcm-button').click();
    });
});
