/**
 * `<hcm-list-filter>` (owner, 2026-11-28): the text box above a long list that keeps the rows whose texts hold every
 * word typed, ignoring case and diacritics (`matchesQuery` of `@hcm/shared`). A clear button empties it, Escape too; with
 * `empty` (no row matched) it says so with a **Clear filter** button. With `hash-key` the query is kept in the address's
 * hash (`#/layers?q=1982`) by `history.replaceState`, so a reload or a shared link keeps it and no navigation happens.
 * Fires `hcm-filter` with `{query}` on every change. The texts are the page's, already localized.
 */
import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from 'lit';

import { defineHcmButton } from './button.js';
import { defineHcmIconButton } from './icon-button.js';
import { defineOnce, emit } from './internal.js';
import { baseStyles, focusRing, typeStyles } from './styles.js';

export const HCM_LIST_FILTER_TAG = 'hcm-list-filter';

/** The query a hash carries under `key` (`#/layers?q=1982` → `1982`), '' for none. */
export function hashQuery(hash: string, key = 'q'): string {
    const at = hash.indexOf('?');
    return at === -1 ? '' : (new URLSearchParams(hash.slice(at + 1)).get(key) ?? '');
}

/** The parameters with the query under `key` set, or removed for a blank one. */
function withQuery(search: string, query: string, key: string): string {
    const params = new URLSearchParams(search);
    if (query.trim() === '') {
        params.delete(key);
    } else {
        params.set(key, query);
    }
    return params.toString();
}

/** The hash with the query under `key` set (or removed for a blank one), the rest of its parameters kept. */
export function withHashQuery(hash: string, query: string, key = 'q'): string {
    const at = hash.indexOf('?');
    const path = at === -1 ? hash : hash.slice(0, at);
    const rest = withQuery(at === -1 ? '' : hash.slice(at + 1), query, key);
    return rest === '' ? path : `${path}?${rest}`;
}

export class HcmListFilter extends LitElement {
    static override readonly properties = {
        value: { type: String },
        label: { type: String },
        clearLabel: { type: String, attribute: 'clear-label' },
        emptyText: { type: String, attribute: 'empty-text' },
        clearFilterLabel: { type: String, attribute: 'clear-filter-label' },
        empty: { type: Boolean, reflect: true },
        hashKey: { type: String, attribute: 'hash-key' },
    };

    static override readonly styles = [
        baseStyles,
        focusRing,
        typeStyles,
        css`
            :host {
                display: block;
            }

            /* The border and the focus ring are the input's own, so the layout checker reads them on the control (archive panel, 2026-11-29). */
            .box {
                position: relative;
            }

            hcm-icon-button {
                position: absolute;
                inset-inline-end: 2px;
                inset-block-start: 50%;
                transform: translateY(-50%);
            }

            label {
                display: block;
                margin-block-end: 4px;
                font: var(--md-sys-typescale-body-medium-font, inherit);
            }

            /* The box has its own Clear button: the browser's search cancel mark would be a second one. */
            input::-webkit-search-cancel-button {
                appearance: none;
            }

            input {
                display: block;
                box-sizing: border-box;
                inline-size: 100%;
                min-block-size: 48px;
                padding-inline: 12px 48px;
                border: 1px solid var(--md-sys-color-outline);
                border-radius: var(--md-sys-shape-corner-extra-small);
                background: transparent;
                color: inherit;
                font: inherit;
            }

            input:focus-visible {
                outline: 2px solid var(--md-sys-color-primary);
                outline-offset: 1px;
            }

            .none {
                margin-block: 12px;
            }
        `,
    ];

    declare value: string;
    declare label: string;
    declare clearLabel: string;
    declare emptyText: string;
    declare clearFilterLabel: string;
    declare empty: boolean;
    /** The hash parameter that keeps the query ('' keeps it nowhere). */
    declare hashKey: string;

    constructor() {
        super();
        this.value = '';
        this.label = '';
        this.clearLabel = '';
        this.emptyText = '';
        this.clearFilterLabel = '';
        this.empty = false;
        this.hashKey = '';
    }

    override connectedCallback(): void {
        super.connectedCallback();
        const query = this.hashKey === '' ? '' : hashQuery(globalThis.location.hash, this.hashKey);
        if (query !== '' && query !== this.value) {
            this.#set(query);
        }
    }

    protected override updated(changed: PropertyValues<this>): void {
        super.updated(changed);
        // Only a new value is written into the box: any other redraw (a live list turning `empty` on) left what was typed but not
        // yet told (a value set by a tool, with only `change`) wiped out, and the Jobs filter "did not stick" (2026-12-02).
        const input = changed.has('value') ? this.renderRoot.querySelector('input') : null;
        if (input !== null && input.value !== this.value) {
            input.value = this.value;
        }
    }

    /** Sets the query, keeps it in the hash and says so (`hcm-filter`). */
    #set(query: string): void {
        this.value = query;
        if (this.hashKey !== '') {
            const hash = withHashQuery(globalThis.location.hash, query, this.hashKey);
            globalThis.history.replaceState(globalThis.history.state, '', hash === '' ? ' ' : hash);
        }
        emit(this, 'hcm-filter', { query });
    }

    readonly #input = (event: Event): void => {
        const value = (event.target as HTMLInputElement).value;
        if (value !== this.value) {
            this.#set(value);
        }
    };

    readonly #key = (event: KeyboardEvent): void => {
        if (event.key === 'Escape' && this.value !== '') {
            event.stopPropagation();
            this.#set('');
        }
    };

    readonly #clear = (): void => {
        this.#set('');
        this.renderRoot.querySelector('input')?.focus();
    };

    #none(): TemplateResult {
        if (!this.empty || this.value.trim() === '') {
            return html``;
        }
        return html`<div class="none" role="status">
            <p>${this.emptyText}</p>
            <hcm-button variant="tonal" icon="close" @click=${this.#clear}>${this.clearFilterLabel}</hcm-button>
        </div>`;
    }

    override render(): TemplateResult {
        const clear =
            this.value === ''
                ? nothing
                : html`<hcm-icon-button icon="close" .label=${this.clearLabel} @click=${this.#clear}></hcm-icon-button>`;
        return html`<label for="q">${this.label}</label>
            <div class="box">
                <input
                    id="q"
                    type="search"
                    autocomplete="off"
                    spellcheck="false"
                    .value=${this.value}
                    @input=${this.#input}
                    @change=${this.#input}
                    @keydown=${this.#key}
                />
                ${clear}
            </div>
            ${this.#none()}`;
    }
}

export function defineHcmListFilter(registry: CustomElementRegistry = customElements): void {
    defineHcmButton(registry);
    defineHcmIconButton(registry);
    defineOnce(registry, HCM_LIST_FILTER_TAG, HcmListFilter);
}

declare global {
    interface HTMLElementTagNameMap {
        'hcm-list-filter': HcmListFilter;
    }
}
