// M20 §23 (docs/research/M20-import-local.md §23): `<hcm-local-replace>`, Replace layers from files on a computer, over a fake feed that a
// fake app's Imagery store hands out, as the admin's `ImageryIntents.localReplace` does.
import { LOCAL_IMPORT_REASONS } from '@hcm/shared';
import { translateAdminArchiveReplace, type AdminArchiveReplaceKey } from '@hcm/shared/admin-archive-replace';
import { axeViolations } from '@hcm/test-support/axe';
import { html, type LitElement } from 'lit';
import { afterEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import type { ArchiveHostPort, ReplaceFeedPort, ReplaceRowPort, ReplaceViewPort } from '../../../src/admin/archive/archive-port.js';
import { defineArchiveElements } from '../../../src/admin/archive/define.js';
import { cleanup, fixture } from '../../helpers.js';
import { deep, deepAll, deepText, updated } from '../shell/fake-app.js';

await defineArchiveElements();

function t(key: AdminArchiveReplaceKey, params?: Readonly<Record<string, string>>, locale: 'ro' | 'en' = 'en'): string {
    return translateAdminArchiveReplace(locale, key, params);
}

function row(id: string, more: Partial<ReplaceRowPort> = {}): ReplaceRowPort {
    return {
        id,
        layerId: 'plan-1911',
        path: '/home/o/Downloads/plan.tif',
        machine: null,
        state: 'queued',
        reason: null,
        versionId: null,
        ...more,
    };
}

function view(more: Partial<ReplaceViewPort> = {}): ReplaceViewPort {
    return { status: 'ready', failure: null, rows: [], computers: [], queueing: false, outcome: null, refusal: null, ...more };
}

class FakeFeed implements ReplaceFeedPort {
    readonly queued: string[] = [];
    readonly calls: string[] = [];
    readonly #listeners = new Set<(state: ReplaceViewPort) => void>();
    answer = true;

    constructor(public state: ReplaceViewPort) {}

    readonly intents = {
        queue: (text: string, computer?: string, addSheets?: string): Promise<boolean> => {
            this.queued.push(text);
            if (addSheets) {
                this.calls.push(`add sheets ${addSheets}`);
            }
            this.calls.push(`queue ${computer ?? ''}`);
            return Promise.resolve(this.answer);
        },
        remove: (itemId: string): Promise<boolean> => {
            this.calls.push(`remove ${itemId}`);
            return Promise.resolve(true);
        },
        retry: (): void => {
            this.calls.push('retry');
        },
    };

    subscribe(listener: (state: ReplaceViewPort) => void): () => void {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
    }

    start(): void {
        this.calls.push('start');
    }

    stop(): void {
        this.calls.push('stop');
    }

    set(changes: Partial<ReplaceViewPort>): void {
        this.state = { ...this.state, ...changes };
        for (const listener of this.#listeners) {
            listener(this.state);
        }
    }
}

class FakeHost implements ArchiveHostPort {
    feed: FakeFeed | null = null;
    fails = false;

    constructor(readonly state: ReplaceViewPort = view()) {}

    readonly content = {
        imagery: {
            intents: {
                localReplace: (): Promise<FakeFeed> => {
                    if (this.fails) {
                        return Promise.reject(new Error('chunk lost'));
                    }
                    this.feed = new FakeFeed(this.state);
                    return Promise.resolve(this.feed);
                },
            },
        },
    };
}

async function card(host: ArchiveHostPort | null, locale: 'ro' | 'en' = 'en'): Promise<LitElement> {
    const element = await fixture<LitElement>(html`<hcm-local-replace .app=${host} locale=${locale}></hcm-local-replace>`);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await updated(element);
    return element;
}

afterEach(cleanup);

describe('<hcm-local-replace>', () => {
    it('happyPath_pastedRowsAreQueuedAndEachItemSaysWhereItIs @S-A236-HAPPY-CARD', async () => {
        const host = new FakeHost(
            view({
                computers: ['nuc'],
                rows: [
                    row('li-1', { machine: 'nuc' }),
                    row('li-2', { state: 'reading' }),
                    row('li-3', { state: 'scanned' }),
                    row('li-4', { state: 'waiting', versionId: 'ar-job-4' }),
                    row('li-5'),
                ],
            }),
        );
        const element = await card(host);
        const text = deepText(element);

        expect(text).toContain(t('adminArchive.replace.state.queued', { computer: 'nuc' }));
        expect(text).toContain(t('adminArchive.replace.state.queuedAny'));
        expect(text).toContain(t('adminArchive.replace.state.reading'));
        expect(text).toContain(t('adminArchive.replace.state.scanned'));
        expect(deep(element, '[data-replace="li-4"] a').getAttribute('href')).toBe('#/imagery/version/ar-job-4');
        const area = deep(element, 'textarea') as HTMLTextAreaElement;
        await page.getByRole('combobox', { name: t('adminArchive.replace.computer') }).selectOptions('nuc');
        await userEvent.fill(area, 'plan-1911\t/home/o/Downloads/plan.tif');
        deep(element, '[data-replace-queue]').click();
        await updated(element);
        expect(host.feed?.calls).toContain('queue nuc');
        expect(host.feed?.queued).toEqual(['plan-1911\t/home/o/Downloads/plan.tif']);
        await updated(element);
        expect((deep(element, 'textarea') as HTMLTextAreaElement).value).toBe('');
        host.feed?.set({ outcome: { kind: 'queued', count: 1 } });
        await updated(element);
        expect(deepText(element)).toContain(t('adminArchive.replace.queued', { count: '1' }));
        expect(await axeViolations(element)).toEqual([]);
    });

    it('keeps the draft and asks for another choice when the selected computer disconnects', async () => {
        const host = new FakeHost(view({ computers: ['desk'] }));
        const element = await card(host);
        const picker = page.getByRole('combobox', { name: t('adminArchive.replace.computer') });
        await picker.selectOptions('desk');
        await userEvent.fill(deep(element, 'textarea'), 'plan\t/scan.tif');
        host.feed?.set({ computers: [] });
        await updated(element);
        expect(deepText(element)).toContain(t('adminArchive.replace.disconnected', { computer: 'desk' }));
        expect(deep(element, '[data-replace-queue]').hasAttribute('disabled')).toBe(true);
        await picker.selectOptions('');
        expect((deep(element, 'textarea') as HTMLTextAreaElement).value).toBe('plan\t/scan.tif');
        expect(deep(element, '[data-replace-queue]').hasAttribute('disabled')).toBe(false);
    });

    it('happyPath_aWaitingOrFailedItemHasRemoveAndOneAComputerReadsHasNone @S-A236-HAPPY-REMOVE', async () => {
        const host = new FakeHost(
            view({ rows: [row('li-1', { machine: 'nuc' }), row('li-2', { state: 'reading' }), row('li-3', { state: 'failed' })] }),
        );
        const element = await card(host);

        expect(deepAll(element, '[data-replace-remove]').map((button) => button.getAttribute('data-replace-remove'))).toEqual([
            'li-1',
            'li-3',
        ]);
        expect(deep(element, '[data-replace-remove="li-1"]').getAttribute('aria-label')).toBe(
            t('adminArchive.replace.removeLabel', { layer: 'plan-1911' }),
        );
        deep(element, '[data-replace-remove="li-1"]').click();
        await updated(element);
        expect(host.feed?.calls).toContain('remove li-1');
    });

    it('badPath_everyFailureSaysWhatHappenedAndWhatToDoAndBadLinesAreNamed @S-A236-BAD-CARD', async () => {
        const rows = LOCAL_IMPORT_REASONS.map((reason, n) => row(`li-${String(n)}`, { state: 'failed', reason }));
        const host = new FakeHost(view({ rows: [...rows, row('li-x', { state: 'failed' })] }));
        const element = await card(host, 'ro');
        const text = deepText(element);

        expect(deepAll(element, '[data-replace-state="failed"]')).toHaveLength(LOCAL_IMPORT_REASONS.length + 1);
        for (const reason of LOCAL_IMPORT_REASONS) {
            expect(text).not.toContain(reason);
        }
        expect(text).toContain(t('adminArchive.replace.why.outsideFolders', undefined, 'ro'));
        host.feed?.set({ outcome: { kind: 'badLines', lines: [1, 3] } });
        await updated(element);
        expect(deepText(element)).toContain(t('adminArchive.replace.badLines', { lines: '1, 3' }, 'ro'));
        if (host.feed !== null) {
            host.feed.answer = false;
        }
        await userEvent.fill(deep(element, 'textarea'), 'x');
        deep(element, '[data-replace-queue]').click();
        await updated(element);
        expect((deep(element, 'textarea') as HTMLTextAreaElement).value).toBe('x');
        for (const outcome of [{ kind: 'tooMany', count: 51 }, { kind: 'empty' }] as const) {
            host.feed?.set({ outcome });
            await updated(element);
            expect(deep(element, '[data-replace-outcome]').getAttribute('data-replace-outcome')).toBe(outcome.kind);
        }
        host.feed?.set({ refusal: { key: 'apiError.imagery.localQueued' } });
        await updated(element);
        expect(deep(element, '[role="alert"] .alert')).toBeTruthy();
    });

    it('badPath_noFeedOrABrokenChunkOrAFailedListShowNothingOrTheError', async () => {
        const none = await card(null);
        expect(deepAll(none, 'textarea')).toHaveLength(0);
        const broken = new FakeHost();
        broken.fails = true;
        expect(deepAll(await card(broken), 'textarea')).toHaveLength(0);

        const failing = new FakeHost(view({ status: 'error', failure: { kind: 'unavailable', code: 'unavailable' } }));
        const element = await card(failing);
        expect(deepAll(element, 'textarea')).toHaveLength(0);
        const loading = await card(new FakeHost(view({ status: 'loading' })));
        expect(deepAll(loading, '[data-state="no-replacements"]')).toHaveLength(0);
        expect(deepAll(await card(new FakeHost()), '[data-state="no-replacements"]')).toHaveLength(1);
        element.remove();
        expect(failing.feed?.calls).toEqual(['start', 'stop']);
    });
});

describe('<hcm-local-replace>: Add sheets', () => {
    it('queues a completed archive for the layer that requested additional sheets', async () => {
        const host = new FakeHost();
        const element = await card(host);
        Object.assign(element, { layerId: 'plan-1911', versionId: 'plan-v1' });
        await updated(element);
        await userEvent.fill(deep(element, '#path'), '/home/o/Downloads/complete.zip');
        deep(element, '[data-replace-queue]').click();
        await updated(element);
        expect(host.feed?.queued).toEqual(['plan-1911\t/home/o/Downloads/complete.zip']);
        expect(host.feed?.calls).toContain('add sheets plan-v1');
    });
});
