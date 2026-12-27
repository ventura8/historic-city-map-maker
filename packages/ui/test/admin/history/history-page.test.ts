/** `<hcm-history-page>` (`docs/research/M2c-interfaces.md` §9.2; A23): recent changes, document versions, restore and revert. */
import { html } from 'lit';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import type { ListStatePort } from '../../../src/admin/area-port.js';
import { AREA_ELEMENTS } from '../../../src/admin/areas/history.js';
import type {
    HistoryDocumentPort,
    HistoryIntentsPort,
    HistoryItemPort,
    HistoryViewState,
} from '../../../src/admin/history/history-port.js';
import { FakeArea } from '../editing/fake-area.js';
import { adminState, cleanup, deep, deepAll, deepText, defineAll, FakeAdminApp, mount, updated } from '../shell/fake-app.js';

function item(overrides: Partial<HistoryItemPort> = {}): HistoryItemPort {
    return {
        entryId: 'e1',
        path: 'cities/bucharest/pois/enei',
        entity: 'poi',
        entityId: 'enei',
        action: 'update',
        changedFields: ['title'],
        by: 'owner-uid',
        at: '2026-10-01T10:00:00.000Z',
        revertOf: null,
        previous: { title: { ro: 'Enei vechi' } },
        name: { ro: 'Enei', en: 'Enei' },
        ...overrides,
    };
}

function list<Item>(items: readonly Item[], overrides: Partial<ListStatePort<Item>> = {}): ListStatePort<Item> {
    const status = overrides.status ?? 'ready';
    const failure = status === 'error' ? { kind: 'failed' as const, code: 'x' } : null;
    return { status, items, hasMore: false, reconnecting: false, failure, ...overrides };
}

function historyDoc(overrides: Partial<HistoryDocumentPort> = {}): HistoryDocumentPort {
    return {
        key: 'poi/enei',
        document: { entity: 'poi', cityId: 'bucharest', entityId: 'enei' },
        current: {
            status: 'ready',
            doc: {
                id: 'enei',
                path: 'cities/bucharest/pois/enei',
                data: { title: { ro: 'Enei nou', en: 'New Enei' } },
                version: 'v2',
                pending: false,
            },
            reconnecting: false,
            failure: null,
        },
        entries: list([
            item({ entryId: 'e2', action: 'update', changedFields: ['title'] }),
            item({ entryId: 'e1', action: 'create', changedFields: [], previous: null }),
        ]),
        ...overrides,
    };
}

function state(overrides: Partial<HistoryViewState> = {}): HistoryViewState {
    return {
        filter: { entity: 'all', action: 'all' },
        recent: list([
            item({ entryId: 'e1', action: 'update' }),
            item({ entryId: 'e2', entity: 'photo', entityId: 'p1', action: 'delete', name: { ro: 'Fațada' } }),
        ]),
        document: null,
        selected: null,
        changes: [{ field: 'title', before: { ro: 'Enei vechi' }, after: { ro: 'Enei nou' } }],
        reverting: null,
        refusal: null,
        people: { 'owner-uid': 'Owner' },
        ...overrides,
    };
}

async function page(
    view: HistoryViewState | null,
    options: {
        readonly params?: readonly string[];
        readonly mode?: 'normal' | 'read-only';
        readonly user?: { readonly uid: string; readonly email: string; readonly displayName: string } | null;
        readonly answers?: Partial<Record<keyof HistoryIntentsPort, unknown>>;
    } = {},
) {
    const area = view === null ? null : new FakeArea<HistoryViewState, HistoryIntentsPort>(view, options.answers);
    const app = new FakeAdminApp(
        adminState({
            route: { id: 'history', params: options.params ?? [] },
            mode: options.mode ?? 'normal',
            user: options.user === undefined ? { uid: 'owner-uid', email: 'owner@e2e.test', displayName: 'Owner' } : options.user,
        }),
    );
    if (area !== null) {
        app.areas.history = area;
    }
    AREA_ELEMENTS.define(customElements);
    const host = await mount<HTMLElement>(html`<hcm-history-page .app=${app} .state=${app.state}></hcm-history-page>`, 1200);
    await updated(host);
    return { host, area, app };
}

function button(host: HTMLElement, label: string): HTMLButtonElement {
    const found = deepAll(host, 'hcm-button').find((entry) => entry.textContent.includes(label));
    if (found === undefined) {
        throw new Error(`no ${label}`);
    }
    return deep(found, 'button') as HTMLButtonElement;
}

describe('<hcm-history-page>', () => {
    beforeAll(() => {
        defineAll();
    });

    afterEach(() => {
        cleanup();
    });

    it('rendersEmptyWhenNoHistoryStoreIsAttached', async () => {
        const { host } = await page(null);
        expect(deepText(host).trim()).toBe('');
    });

    it('rendersRecentListFiltersSelectionAndRestoreConfirm', async () => {
        const recent = list([item({ entryId: 'e1' }), item({ entryId: 'e2', action: 'delete', name: { ro: 'Fațada' } })], {
            hasMore: true,
            reconnecting: true,
        });
        const { host, area } = await page(state({ recent }), { answers: { revert: Promise.resolve(true) } });
        const text = deepText(host);
        expect(text).toContain('Enei');
        expect(text).toContain('Fațada');

        const entitySelect = deep(host, '#entity') as HTMLSelectElement;
        entitySelect.value = 'poi';
        entitySelect.dispatchEvent(new Event('change'));

        const actionSelect = deep(host, '#action') as HTMLSelectElement;
        actionSelect.value = 'delete';
        actionSelect.dispatchEvent(new Event('change'));

        (deep(host, 'a.row') as HTMLAnchorElement).click();
        button(host, 'Load more').click();

        button(host, 'Restore').click();
        await updated(host);
        deep(host, 'hcm-confirm-dialog').dispatchEvent(new CustomEvent('hcm-cancel'));
        await updated(host);

        button(host, 'Restore').click();
        await updated(host);
        deep(host, 'hcm-confirm-dialog').dispatchEvent(new CustomEvent('hcm-confirm'));
        await updated(host);

        expect(area?.named('setFilter')).toEqual(['setFilter {"entity":"poi"}', 'setFilter {"action":"delete"}']);
        expect(area?.named('select')).toEqual(['select "e1"']);
        expect(area?.named('more')).toEqual(['more']);
        expect(area?.named('revert')).toHaveLength(1);
    });

    it('handlesRecentErrorRetryRefusalAndReadOnly', async () => {
        const { host, area } = await page(
            state({
                recent: list([], { status: 'error' }),
                refusal: { key: 'adminContent.history.notFound' },
            }),
            { mode: 'read-only', user: null },
        );
        expect(deep(host, '[role="alert"]')).toBeTruthy();
        button(host, 'Try again').click();
        expect(area?.named('retry')).toEqual(['retry']);
        deep(host, 'hcm-confirm-dialog').dispatchEvent(new CustomEvent('hcm-confirm'));
        expect(area?.named('revert')).toEqual([]);
    });

    it('rendersDocumentVersionsRevertSelectionAndBack', async () => {
        const entries = list([item({ entryId: 'e2' }), item({ entryId: 'e1', action: 'create', previous: null })], { hasMore: true });
        const { host, area } = await page(state({ document: historyDoc({ entries }), selected: 'e2' }), {
            params: ['poi', 'enei'],
            answers: { revert: Promise.resolve(true) },
        });
        const text = deepText(host);
        expect(text).toContain('New Enei');
        expect(text).toContain('All changes');

        const versionButtons = deepAll(host, 'button.row') as HTMLButtonElement[];
        expect(versionButtons).toHaveLength(2);
        versionButtons[1]?.click();
        button(host, 'Load more').click();
        deep(host, 'hcm-list-detail').dispatchEvent(new CustomEvent('hcm-back'));

        button(host, 'Revert').click();
        await updated(host);
        deep(host, 'hcm-confirm-dialog').dispatchEvent(new CustomEvent('hcm-confirm'));
        await updated(host);

        expect(area?.named('select')).toEqual(['select "e1"', 'select null']);
        expect(area?.named('more')).toEqual(['more']);
        expect(area?.named('revert')).toHaveLength(1);
    });

    it('rendersDeletedDocumentEmptyEntriesAndDocumentErrorRetry', async () => {
        const deletedDoc = historyDoc({
            current: { status: 'ready', doc: null, reconnecting: true, failure: null },
            entries: list([item({ entryId: 'e1', action: 'delete' })]),
        });
        const { host, area } = await page(state({ document: deletedDoc, selected: null, reverting: 'e1' }), {
            params: ['poi', 'enei'],
            user: null,
        });
        expect(deepText(host)).toContain('Deleted now');
        expect(button(host, 'Restore').disabled).toBe(true);

        area?.set({
            document: historyDoc({
                document: null,
                current: { status: 'ready', doc: null, reconnecting: false, failure: null },
                entries: list([], { status: 'error' }),
            }),
            selected: null,
        });
        await updated(host);
        button(host, 'Try again').click();
        expect(area?.named('retry')).toEqual(['retry']);
    });
});
