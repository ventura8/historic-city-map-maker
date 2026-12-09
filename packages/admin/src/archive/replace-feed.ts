/**
 * M20 §23's card as the admin shows it (`docs/research/M20-import-local.md` §23): the city's queued replacements of a layer from a file
 * on a computer (`cities/{city}/localImports`, newest first, live: queued, reading, scanned, waiting with its version, failed with why),
 * and Queue, which sends the pasted rows to `imagery.queueLocalReplace` once every line parses.
 */
import { FIRESTORE_PATHS, localImportDocSchema, workerDocSchema, type WorkerDoc, type LocalImportDoc } from '@hcm/shared';

import type { LoadStatus } from '../content/list.js';
import { LiveList } from '../content/list.js';
import type { ContentServices, StoreFailure } from '../content/services.js';
import { refusalOf } from '../imagery/api.js';
import { Store } from '../state/store.js';
import type { NoticeInput } from '../state/state.js';
import { parseRows, replaceRowOf, type ReplaceRow } from './replace-model.js';

/** What Queue last said: how many were queued, the lines that do not parse, too many rows, or nothing to queue. */
type ReplaceOutcome =
    | { readonly kind: 'queued'; readonly count: number }
    | { readonly kind: 'badLines'; readonly lines: readonly number[] }
    | { readonly kind: 'tooMany'; readonly count: number }
    | { readonly kind: 'empty' };

export interface ReplaceState {
    readonly status: LoadStatus;
    readonly failure: StoreFailure | null;
    readonly rows: readonly ReplaceRow[];
    readonly computers: readonly string[];
    readonly queueing: boolean;
    readonly outcome: ReplaceOutcome | null;
    readonly refusal: NoticeInput | null;
}

const INITIAL: ReplaceState = { status: 'loading', failure: null, rows: [], computers: [], queueing: false, outcome: null, refusal: null };

function outcomeOf(parsed: ReturnType<typeof parseRows>): ReplaceOutcome | null {
    if ('badLines' in parsed) {
        return { kind: 'badLines', lines: parsed.badLines };
    }
    if ('tooMany' in parsed) {
        return { kind: 'tooMany', count: parsed.tooMany };
    }
    return 'empty' in parsed ? { kind: 'empty' } : null;
}

/** The parsed rows, each adding its sheets to the named version when one is (Add sheets). */
function withSheets<T extends object>(items: readonly T[], addSheets: string | undefined): (T & { readonly addSheets?: string })[] {
    return addSheets === undefined ? [...items] : items.map((item) => ({ ...item, addSheets }));
}

export class ReplaceFeed {
    readonly #services: ContentServices;
    readonly #cell: Store<ReplaceState>;
    readonly #items: LiveList<LocalImportDoc, ReplaceRow>;
    readonly #computers: LiveList<WorkerDoc, string | undefined>;
    readonly intents: {
        queue(text: string, computer?: string, addSheets?: string): Promise<boolean>;
        remove(itemId: string): Promise<boolean>;
        retry(): void;
    };

    constructor(services: ContentServices) {
        this.#services = services;
        this.#cell = new Store<ReplaceState>(INITIAL, services.log);
        const { store, clock, cityId } = services;
        this.#items = new LiveList({
            ...{ store, clock, collection: FIRESTORE_PATHS.localImports(cityId), schema: localImportDocSchema, map: replaceRowOf },
            denied: () => {
                services.denied();
            },
            changed: (list) => {
                this.#cell.update({ status: list.status, failure: list.failure, rows: list.items });
            },
        });
        this.#computers = new LiveList({
            store,
            clock,
            collection: FIRESTORE_PATHS.workers(cityId),
            schema: workerDocSchema,
            pageSize: 50, // Same query limit and eligibility as imagery.queueLocalReplace.
            map: ({ data }) => (data.revokedAt === undefined ? data.host : undefined),
            denied: services.denied,
            changed: (list) => {
                const hosts = list.items.filter((host): host is string => host !== undefined);
                this.#cell.update({ computers: [...new Set(hosts)].sort((left, right) => left.localeCompare(right)) });
            },
        });
        this.intents = {
            queue: (text, computer, addSheets) => this.#queue(text, computer, addSheets),
            remove: (itemId) => this.#remove(itemId),
            retry: () => {
                this.#items.retry();
            },
        };
    }

    get state(): ReplaceState {
        return this.#cell.state;
    }

    subscribe(listener: (state: ReplaceState) => void): () => void {
        return this.#cell.subscribe(listener);
    }

    start(): void {
        this.#computers.show({});
        this.#items.show({ orderBy: [['createdAt', 'desc']] });
    }

    stop(): void {
        this.#computers.stop();
        this.#items.stop();
    }

    async #queue(text: string, computer?: string, addSheets?: string): Promise<boolean> {
        const parsed = parseRows(text, computer);
        const said = outcomeOf(parsed);
        if (said !== null || !('items' in parsed) || this.#cell.state.queueing) {
            this.#cell.update({ outcome: said, refusal: null });
            return false;
        }
        this.#cell.update({ queueing: true, outcome: null, refusal: null });
        try {
            const answer = await this.#services.callables.call('imagery.queueLocalReplace', {
                cityId: this.#services.cityId,
                items: withSheets(parsed.items, addSheets),
            });
            this.#cell.update({ queueing: false, outcome: { kind: 'queued', count: answer.items.length } });
            return true;
        } catch (error) {
            this.#cell.update({ queueing: false, refusal: refusalOf(error) });
            return false;
        }
    }

    /** The item removed by the server (the live list then drops it); a refusal is said with what to do. */
    async #remove(itemId: string): Promise<boolean> {
        this.#cell.update({ outcome: null, refusal: null });
        try {
            await this.#services.callables.call('imagery.removeLocalReplace', { cityId: this.#services.cityId, itemId });
            return true;
        } catch (error) {
            this.#cell.update({ refusal: refusalOf(error) });
            return false;
        }
    }
}

/** The card's feed over the area's services (the Imagery store hands it to the element: `ImageryIntents.localReplace`). */
export function createReplaceFeed(services: ContentServices): ReplaceFeed {
    return new ReplaceFeed(services);
}
