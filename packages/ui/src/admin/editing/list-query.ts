/**
 * A list page's filter (owner, 2026-11-28): the typed query, the box above the list (`filterBox`) and the rows it keeps
 * (`filterByQuery`). One per page; a typed query asks the page to draw again.
 */
import { filterByQuery, type FilterField, type UiLocale } from '@hcm/shared';
import type { ReactiveController, ReactiveControllerHost, TemplateResult } from 'lit';

import { filterBox } from './states.js';

export class ListQuery<Item> implements ReactiveController {
    /** The query as typed ('' keeps every row). */
    query = '';
    readonly #host: ReactiveControllerHost;
    readonly #fields: (item: Item) => readonly FilterField[];

    constructor(host: ReactiveControllerHost, fields: (item: Item) => readonly FilterField[]) {
        this.#host = host;
        this.#fields = fields;
        host.addController(this);
    }

    hostConnected(): void {
        // Nothing to start: the box reads the hash's query itself and says so with `hcm-filter`.
    }

    /** The rows the query keeps, in their order. */
    readonly keep = (items: readonly Item[]): readonly Item[] => filterByQuery(items, this.query, this.#fields);

    /** The filter box above `items`: "no matches" with Clear filter when the query keeps none of them. */
    box(locale: UiLocale, items: readonly Item[]): TemplateResult {
        return filterBox(locale, { query: this.query, empty: this.keep(items).length === 0, changed: this.#changed });
    }

    readonly #changed = (query: string): void => {
        this.query = query;
        this.#host.requestUpdate();
    };
}
