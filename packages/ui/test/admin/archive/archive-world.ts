// The fake feed and app of M20's element tests (archive.test.ts, archive-delete.test.ts): an archive's report and its feed.
import type { ArchiveSeries } from '@hcm/shared';
import { translateAdminArchive, type AdminArchiveKey } from '@hcm/shared/admin-archive';
import { html, type LitElement } from 'lit';

import type { ArchiveFeedPort, ArchiveHostPort, ArchiveViewPort, LocalFilePort } from '../../../src/admin/archive/archive-port.js';
import { defineArchiveElements } from '../../../src/admin/archive/define.js';
import { fixture } from '../../helpers.js';
import { deep, updated } from '../shell/fake-app.js';

await defineArchiveElements();

export const ARCHIVE = 'ar-0123456789abcdef';

export function t(key: AdminArchiveKey, params?: Readonly<Record<string, string>>, locale: 'ro' | 'en' = 'en'): string {
    return translateAdminArchive(locale, key, params);
}

function series(n: number, more: Partial<ArchiveSeries> = {}): ArchiveSeries {
    return {
        seriesId: `s-${String(n).padStart(12, '0')}`,
        class: 'grid',
        title: `Plan ${String(n)}`,
        year: 1911,
        files: 4545,
        bytes: 4_000_000,
        action: 'import',
        encoding: 'lineart',
        rights: { licence: 'PD', state: 'clear', year: '1911' },
        estimate: { maxzoom: 19, tilesBytes: 1_000_000_000, minutes: 75, auto: 'likely' },
        order: n,
        ...more,
    };
}

export const SERIES = [
    series(0),
    series(1, {
        class: 'single',
        title: 'IPB 1974',
        year: 1974,
        yearLabel: '1962–1978',
        rights: { licence: 'unknown', state: 'needs-confirmation', year: '1974' },
    }),
    series(2, {
        action: 'skip',
        reason: 'do-not-publish',
        title: 'Oltean',
        estimate: { maxzoom: 16, tilesBytes: 0, minutes: 0, auto: 'points' },
    }),
];

export function view(changes: Partial<ArchiveViewPort> = {}): ArchiveViewPort {
    return {
        ...{ status: 'ready', failure: null, connected: true, importUrl: 'http://127.0.0.1:8765/import?lat=44.4300' },
        archives: [{ id: ARCHIVE, name: 'harti.zip', files: 5703, bytes: 9_000_000_000, series: 64, imported: false }],
        layers: [],
        open: {
            id: ARCHIVE,
            status: 'ready',
            report: {
                name: 'harti.zip',
                files: 5703,
                bytes: 9_000_000_000,
                series: SERIES,
                skipped: [['not-a-map', 50]],
                imported: false,
                importedSeries: [],
            },
        },
        edits: {
            [SERIES[0]?.seriesId ?? '']: { include: true, title: 'Plan 0', year: '1911', confirmedBy: null, replaces: null },
            [SERIES[1]?.seriesId ?? '']: { include: true, title: 'IPB 1974', year: '1974', confirmedBy: null, replaces: null },
            [SERIES[2]?.seriesId ?? '']: { include: false, title: 'Oltean', year: '1911', confirmedBy: null, replaces: null },
        },
        ...{ progress: {}, importing: false, deleting: false, result: null, refusal: null },
        local: { phase: 'idle', percent: 0, done: 0, total: 0, error: null },
        ...changes,
    };
}

export class FakeFeed implements ArchiveFeedPort {
    readonly calls: string[] = [];
    readonly #listeners = new Set<(state: ArchiveViewPort) => void>();

    constructor(public state: ArchiveViewPort) {}

    readonly intents = {
        open: (id: string | null): void => {
            this.calls.push(`open ${String(id)}`);
        },
        setInclude: (id: string, on: boolean): void => {
            this.calls.push(`include ${id} ${String(on)}`);
        },
        setTitle: (id: string, title: string): void => {
            this.calls.push(`title ${id} ${title}`);
        },
        setYear: (id: string, year: string): void => {
            this.calls.push(`year ${id} ${year}`);
        },
        confirmRights: (id: string, by: string): void => {
            this.calls.push(`rights ${id} ${by}`);
        },
        markRightsUnclear: (id: string): void => {
            this.calls.push(`rightsUnclear ${id}`);
        },
        setReplaces: (id: string, layerId: string | null): void => {
            this.calls.push(`replaces ${id} ${String(layerId)}`);
        },
        import: (): Promise<boolean> => {
            this.calls.push('import');
            return Promise.resolve(true);
        },
        deleteArchive: (): Promise<boolean> => {
            this.calls.push('deleteArchive');
            return Promise.resolve(true);
        },
        retry: (): void => {
            this.calls.push('retry');
        },
        importLocal: (files: readonly LocalFilePort[], source: 'folder' | 'zip', name: string): Promise<void> => {
            this.calls.push(`importLocal ${source} ${name} ${files.map((each) => each.path).join(',')}`);
            return Promise.resolve();
        },
        cancelLocal: (): Promise<void> => {
            this.calls.push('cancelLocal');
            return Promise.resolve();
        },
    };

    subscribe(listener: (state: ArchiveViewPort) => void): () => void {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
    }

    start(): void {
        this.calls.push('start');
    }

    stop(): void {
        this.calls.push('stop');
    }

    set(changes: Partial<ArchiveViewPort>): void {
        this.state = { ...this.state, ...changes };
        for (const listener of this.#listeners) {
            listener(this.state);
        }
    }
}

export class FakeHost implements ArchiveHostPort {
    readonly feeds: FakeFeed[] = [];
    fails = false;

    constructor(readonly state: ArchiveViewPort = view()) {}

    readonly content = {
        imagery: {
            intents: {
                archive: (): Promise<FakeFeed> => {
                    if (this.fails) {
                        return Promise.reject(new Error('chunk lost'));
                    }
                    const feed = new FakeFeed(this.state);
                    this.feeds.push(feed);
                    return Promise.resolve(feed);
                },
            },
        },
    };

    get feed(): FakeFeed {
        const feed = this.feeds.at(-1);
        if (feed === undefined) {
            throw new Error('no feed yet');
        }
        return feed;
    }
}

export async function settled(element: LitElement): Promise<LitElement> {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await updated(element);
    return element;
}

export async function panel(host: ArchiveHostPort | null, locale: 'ro' | 'en' = 'en'): Promise<LitElement> {
    return settled(await fixture<LitElement>(html`<hcm-archive-panel .app=${host} locale=${locale}></hcm-archive-panel>`));
}

export async function report(host: ArchiveHostPort, readOnly = false): Promise<LitElement> {
    return settled(
        await fixture<LitElement>(
            html`<hcm-archive-report .app=${host} locale="en" archive=${ARCHIVE} ?read-only=${readOnly}></hcm-archive-report>`,
        ),
    );
}

export function button(element: Element, selector: string): HTMLElement & { disabled: boolean } {
    return deep(element, selector) as HTMLElement & { disabled: boolean };
}
