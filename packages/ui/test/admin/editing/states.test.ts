import { html, nothing, render, type TemplateResult } from 'lit';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ListStatePort } from '../../../src/admin/area-port.js';
import {
    current,
    errorTemplate,
    failureText,
    formatDay,
    formatWhen,
    listBody,
    loadingTemplate,
    reconnectingStatus,
    whoText,
    type ListTexts,
} from '../../../src/admin/editing/states.js';
import { contentText } from '../../../src/admin/shell/text.js';

const hosts: HTMLElement[] = [];

function mount(template: TemplateResult): HTMLElement {
    const host = document.createElement('div');
    document.body.append(host);
    hosts.push(host);
    render(template, host);
    return host;
}

afterEach(() => {
    for (const host of hosts.splice(0)) {
        host.remove();
    }
});

describe('date and actor formatting', () => {
    it('happyPath_formatsDateTimeAndDayInTheAdminLocale', () => {
        const iso = '2026-10-17T14:02:00.000Z';
        const expectedWhenEn = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
        const expectedWhenRo = new Intl.DateTimeFormat('ro', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
        const expectedDayEn = new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(new Date(iso));
        const expectedDayRo = new Intl.DateTimeFormat('ro', { dateStyle: 'medium' }).format(new Date(iso));

        expect(formatWhen('en', iso)).toBe(expectedWhenEn);
        expect(formatWhen('ro', iso)).toBe(expectedWhenRo);
        expect(formatDay('en', iso)).toBe(expectedDayEn);
        expect(formatDay('ro', iso)).toBe(expectedDayRo);
    });

    it('happyPath_whoTextNamesSelfServerKnownPersonOrFallback', () => {
        expect(whoText('en', 'u-1', 'u-1', { 'u-1': 'Ana' })).toBe(contentText('en', 'adminContent.common.you'));
        expect(whoText('en', 'system:worker', 'u-1')).toBe(contentText('en', 'adminContent.common.server'));
        expect(whoText('en', 'u-2', 'u-1', { 'u-2': 'Ana' })).toBe('Ana');
        expect(whoText('en', 'u-3', 'u-1')).toBe(contentText('en', 'adminContent.common.someone'));
        expect(whoText('ro', 'u-3', null, {})).toBe(contentText('ro', 'adminContent.common.someone'));
    });
});

describe('failureText and status templates', () => {
    it('badPath_failureTextDistinguishesDeniedFromOtherAndMissingFailures', () => {
        expect(failureText('en', { kind: 'denied', code: 'permission-denied' })).toBe(contentText('en', 'adminContent.common.denied'));
        expect(failureText('en', { kind: 'failed', code: 'internal' })).toBe(
            contentText('en', 'adminContent.common.loadFailed', { code: 'internal' }),
        );
        expect(failureText('en', null)).toBe(contentText('en', 'adminContent.common.loadFailed', { code: 'unknown' }));
    });

    it('happyPath_reconnectingStatusKeepsTheLiveRegionPresentWithAndWithoutText', () => {
        const offline = mount(reconnectingStatus('en', true));
        const offlineStatus = offline.querySelector<HTMLElement>('[role="status"]');
        expect(offlineStatus?.textContent).toBe(contentText('en', 'adminContent.common.reconnecting'));

        const online = mount(reconnectingStatus('en', false));
        const onlineStatus = online.querySelector<HTMLElement>('[role="status"]');
        expect(onlineStatus?.textContent).toBe('');
    });

    it('happyPath_loadingTemplateAnnouncesLoadingOnce', () => {
        const host = mount(loadingTemplate('en'));
        const text = contentText('en', 'adminContent.common.loading');
        expect(host.querySelector('[role="status"]')?.textContent?.trim()).toBe(text);
        const indicator = host.querySelector<HTMLElement & { label?: string }>('hcm-loading-indicator');
        expect(indicator?.label).toBe(text);
    });

    it('badPath_errorTemplateShowsReasonAndInvokesRetry', () => {
        const retry = vi.fn();
        const host = mount(errorTemplate('en', { kind: 'unavailable', code: 'unavailable' }, retry));
        expect(host.querySelector('[role="alert"]')?.textContent).toContain(
            contentText('en', 'adminContent.common.loadFailed', { code: 'unavailable' }),
        );
        host.querySelector<HTMLElement>('hcm-button')?.click();
        expect(retry).toHaveBeenCalledTimes(1);
    });
});

describe('listBody and current', () => {
    const texts: ListTexts = { empty: 'adminContent.jobs.empty', icon: 'pending_actions' };
    const textsWithHint: ListTexts = { ...texts, emptyHint: 'adminContent.jobs.emptyHint' };

    it('badPath_listBodyRendersErrorState', () => {
        const retry = vi.fn();
        const more = vi.fn();
        const list: ListStatePort<string> = {
            status: 'error',
            items: [],
            hasMore: false,
            reconnecting: false,
            failure: { kind: 'denied', code: 'permission-denied' },
        };
        const host = mount(listBody('en', list, texts, { retry, more, items: () => html`<p>items</p>` }));
        expect(host.querySelector('[role="alert"]')?.textContent).toContain(contentText('en', 'adminContent.common.denied'));
        host.querySelector<HTMLElement>('hcm-button')?.click();
        expect(retry).toHaveBeenCalledTimes(1);
    });

    it('happyPath_listBodyRendersLoadingAndEmptyStatesWithAndWithoutHint', () => {
        const handlers = { retry: vi.fn(), more: vi.fn(), items: () => html`<p>items</p>` };
        const loadingList: ListStatePort<string> = {
            status: 'loading',
            items: [],
            hasMore: false,
            reconnecting: false,
            failure: null,
        };
        const loadingHost = mount(listBody('en', loadingList, texts, handlers));
        expect(loadingHost.querySelector('hcm-loading-indicator')).not.toBeNull();

        const emptyList: ListStatePort<string> = {
            status: 'ready',
            items: [],
            hasMore: false,
            reconnecting: false,
            failure: null,
        };
        const emptyNoHintHost = mount(listBody('en', emptyList, texts, handlers));
        const emptyNoHint = emptyNoHintHost.querySelector<HTMLElement & { icon?: string; text?: string; hint?: string }>('hcm-empty-state');
        expect(emptyNoHint?.icon).toBe('pending_actions');
        expect(emptyNoHint?.text).toBe(contentText('en', 'adminContent.jobs.empty'));
        expect(emptyNoHint?.hint).toBe('');

        const emptyHintHost = mount(listBody('en', emptyList, textsWithHint, handlers));
        const emptyHint = emptyHintHost.querySelector<HTMLElement & { hint?: string }>('hcm-empty-state');
        expect(emptyHint?.hint).toBe(contentText('en', 'adminContent.jobs.emptyHint'));
    });

    it('happyPath_listBodyRendersItemsAndOptionalMoreButton', () => {
        const more = vi.fn();
        const handlers = {
            retry: vi.fn(),
            more,
            items: (items: readonly string[]) =>
                html`<ul class="rows">
                    ${items.map((item) => html`<li>${item}</li>`)}
                </ul>`,
        };
        const withMore: ListStatePort<string> = {
            status: 'ready',
            items: ['one', 'two'],
            hasMore: true,
            reconnecting: false,
            failure: null,
        };
        const hostWithMore = mount(listBody('en', withMore, texts, handlers));
        expect(hostWithMore.querySelectorAll('li')).toHaveLength(2);
        hostWithMore.querySelector<HTMLElement>('.actions.more hcm-button')?.click();
        expect(more).toHaveBeenCalledTimes(1);

        const withoutMore: ListStatePort<string> = { ...withMore, hasMore: false };
        const hostWithoutMore = mount(listBody('en', withoutMore, texts, handlers));
        expect(hostWithoutMore.querySelectorAll('li')).toHaveLength(2);
        expect(hostWithoutMore.querySelector('.actions.more')).toBeNull();
    });

    it('happyPath_currentReturnsPageWhenSelectedAndNothingOtherwise', () => {
        expect(current(true)).toBe('page');
        expect(current(false)).toBe(nothing);
    });
});
