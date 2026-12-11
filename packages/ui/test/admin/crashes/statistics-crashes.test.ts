import { render } from 'lit';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CrashesIntentsPort, CrashesViewState, CrashGroupPort } from '../../../src/admin/crashes/crashes-port.js';
import { causeTitle, crashesSection } from '../../../src/admin/crashes/statistics-crashes.js';
import { crashesState } from '../ops/fixtures.js';
import { statistics } from '../ops/statistics-fixtures.js';

function makeGroup(overrides: Partial<CrashGroupPort> = {}, includeVersion = true): CrashGroupPort {
    return {
        groupId: 'g-1',
        message: 'TypeError: cannot read properties of undefined',
        service: 'admin',
        ...(includeVersion ? { version: '1.2.3' } : {}),
        count: 42,
        frames: ['at draw (index.js:10:5)'],
        page: 'https://demo-hcm.web.app/admin/',
        client: 'Firefox 145',
        affectedUsers: 2,
        firstSeen: '2026-10-10T10:00:00.000Z',
        lastSeen: '2026-10-17T10:00:00.000Z',
        resolution: 'OPEN',
        ...overrides,
    };
}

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

function renderSection(view: CrashesViewState, intents: CrashesIntentsPort | null = null): HTMLDivElement {
    const container = document.createElement('div');
    document.body.append(container);
    render(
        crashesSection('en', view, intents, (groupId) => `https://console.cloud.google.com/errors/detail/${groupId}`),
        container,
    );
    return container;
}

describe('statistics-crashes', () => {
    afterEach(() => {
        document.body.replaceChildren();
    });

    it('happyPath_causeTitleKeepsShortSingleLineAndTrimsLongOrMultilineMessages', () => {
        expect(causeTitle('  Short error  ')).toBe('Short error');
        expect(causeTitle('First line\nSecond line')).toBe('First line');

        const longLine = `${'a'.repeat(119)}bcdef`;
        const title = causeTitle(longLine);
        expect(title).toBe(`${'a'.repeat(119)}…`);
        expect(title.length).toBe(120);
    });

    it('happyPath_rendersGroupsWithFullTextReleaseFallbackAndTenItemCap', () => {
        const groups: CrashGroupPort[] = [
            makeGroup({ groupId: 'short', message: 'Short crash', version: '2.0.0', count: 5 }),
            makeGroup({ groupId: 'multi', message: 'Line one\nLine two', count: 12 }, false),
            ...Array.from({ length: 10 }, (_, index) => makeGroup({ groupId: `extra-${String(index)}`, message: `Err ${String(index)}` })),
        ];
        const container = renderSection(crashesState({ status: 'ready', groups, statistics: statistics({ days: 90 }) }));

        const items = container.querySelectorAll('li.error-item');
        expect(items).toHaveLength(10);

        const first = items[0];
        expect(first?.querySelector('.error-title')?.textContent).toBe('Short crash');
        expect(first?.querySelector('details.more')).toBeNull();
        expect(first?.querySelector<HTMLAnchorElement>('a.external')?.href).toBe('https://console.cloud.google.com/errors/detail/short');

        const second = items[1];
        expect(second?.querySelector('.error-title')?.textContent).toBe('Line one');
        expect(second?.querySelector('details.more pre.cause')?.textContent).toBe('Line one\nLine two');
        expect(second?.querySelector('.note')?.textContent).toContain('—');

        expect(container.querySelectorAll('section.crash-groups > p.note')).toHaveLength(1);
    });

    it('happyPath_rendersLoadingAndEmptyStatesWithoutLongestNoteOn28Days', () => {
        const loading = renderSection(crashesState({ status: 'loading', groups: [], statistics: statistics({ days: 28 }) }));
        expect(loading.querySelector('[role="status"]')).not.toBeNull();
        expect(loading.querySelector('ul.errors')).toBeNull();

        const empty = renderSection(crashesState({ status: 'ready', groups: [], statistics: statistics({ days: 28 }) }));
        expect(empty.querySelector('ul.errors')).toBeNull();
        expect(empty.querySelectorAll('p.note')).toHaveLength(1);
    });

    it('badPath_rendersErrorWithApiDisabledLinkAndRetryIntent', () => {
        const intents = makeIntents();
        const view = crashesState({
            status: 'error',
            groups: [],
            apiDisabled: true,
            failure: { key: 'adminContent.crashes.apiDisabled' },
        });
        const container = renderSection(view, intents);

        expect(container.querySelector('[role="alert"]')?.textContent.trim().length).toBeGreaterThan(0);
        expect(container.querySelector<HTMLAnchorElement>('a[href="#/setup/analytics"]')).not.toBeNull();

        const retryButton = container.querySelector<HTMLElement>('hcm-button');
        retryButton?.click();
        expect(intents.retry).toHaveBeenCalledTimes(1);
    });

    it('badPath_rendersErrorWithoutApiDisabledAndHandlesNullIntentsOnRetry', () => {
        const view = crashesState({
            status: 'error',
            groups: [],
            apiDisabled: false,
            failure: { key: 'adminContent.crashes.apiDisabled' },
        });
        const container = renderSection(view, null);

        expect(container.querySelector('[role="alert"]')?.textContent.trim().length).toBeGreaterThan(0);
        expect(container.querySelector('a[href="#/setup/analytics"]')).toBeNull();

        const retryButton = container.querySelector<HTMLElement>('hcm-button');
        expect(() => retryButton?.click()).not.toThrow();
    });
});
