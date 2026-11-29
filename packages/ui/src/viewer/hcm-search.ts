/**
 * `<hcm-search>`: the public viewer's manifest search bar. Finds places, POIs, disappeared streets, photos and stories
 * from the already-loaded `Manifest` without network calls, and dispatches `hcm-search-select` when a visitor picks a
 * result so the viewer flies the map there and opens it. The input is an ARIA combobox: its options take no focus and hold
 * no button (axe's nested-interactive, the tour of 2026-11-29), the arrows move `aria-activedescendant` over them and a
 * click or Enter picks one. Results wrap rather than clip at 320 px and are 48 px tall; the clear button is a 48 px target
 * beside the field.
 */
import { DEFAULT_LOCALE, translate, type Manifest, type ViewerLocale } from '@hcm/shared';
import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from 'lit';

import { defineOnce } from '../components/internal.js';
import { focusRing, stateLayer } from '../components/styles.js';
import { EMPTY } from './empty.js';
import { baseStyles } from './shared-styles.js';
import { searchManifest, type SearchResult } from './viewer-search.js';

import { TodaySearch, type TodayGeocoder } from './today-search.js';

export const HCM_SEARCH_TAG = 'hcm-search';

const LISTBOX_ID = 'hcm-search-results';

/** The id of the option at `index`, which the combobox names as its active descendant. */
function optionId(index: number): string {
    return `${LISTBOX_ID}-${String(index)}`;
}

export class HcmSearch extends LitElement {
    static override readonly properties = {
        geocoder: { attribute: false },
        manifest: { attribute: false },
        locale: { type: String },
        query: { state: true },
        /* Reflected: on a short window the viewer's leading column steps aside while the list is open (dock-styles.ts). */
        open: { type: Boolean, reflect: true },
        activeIndex: { state: true },
    };

    static override readonly styles = [
        baseStyles,
        focusRing,
        stateLayer,
        css`
            :host {
                display: block;
                inline-size: 100%;
            }

            .box {
                position: relative;
            }

            /*
             * The input is the pill itself, its outline the field's boundary at 3:1 or more against its surface (WCAG 1.4.11;
             * lesson 804: a borderless input inside a filled pill reached 1:1, and over the map the pill's own edge cannot be
             * measured). The search icon sits over its start; the clear button, a 48 px target, beside its end: over the input
             * it hid the field's own points (the tour's occlusion check, 2026-11-29).
             */
            .field {
                position: relative;
                display: flex;
                gap: 4px;
                align-items: center;
            }

            .field > hcm-icon {
                position: absolute;
                inset-block-start: 50%;
                inset-inline-start: 12px;
                translate: 0 -50%;
                color: var(--md-sys-color-on-surface-variant);
                pointer-events: none;
            }

            input {
                box-sizing: border-box;
                flex: 1 1 auto;
                min-inline-size: 0;
                min-block-size: 48px;
                margin: 0;
                padding-block: 0;
                padding-inline: 44px 16px;
                border: 1px solid var(--md-sys-color-outline);
                border-radius: var(--md-sys-shape-corner-full);
                background: var(--md-sys-color-surface-container-high);
                box-shadow: var(--md-sys-elevation-level2);
                color: var(--md-sys-color-on-surface);
                font: inherit;
                font-size: var(--md-sys-typescale-body-medium-size, 14px);
                line-height: 1.4;
            }

            input::placeholder {
                color: var(--md-sys-color-on-surface-variant);
            }

            .clear {
                position: relative;
                display: inline-grid;
                place-items: center;
                flex: none;
                inline-size: 48px;
                block-size: 48px;
                padding: 0;
                border: 1px solid var(--md-sys-color-outline);
                border-radius: var(--md-sys-shape-corner-full);
                background: var(--md-sys-color-surface-container-high);
                color: var(--md-sys-color-on-surface-variant);
                box-shadow: var(--md-sys-elevation-level2);
                cursor: pointer;
            }

            .results {
                position: absolute;
                inset-inline: 0;
                inset-block-start: calc(100% + 6px);
                max-block-size: min(320px, 50vh);
                overflow-y: auto;
                margin: 0;
                padding: 6px;
                list-style: none;
                border-radius: var(--md-sys-shape-corner-large, 16px);
                background: var(--md-sys-color-surface-container-high);
                color: var(--md-sys-color-on-surface);
                box-shadow: var(--md-sys-elevation-level3, var(--md-sys-elevation-level2));
            }

            .result {
                display: flex;
                box-sizing: border-box;
                align-items: center;
                gap: 10px;
                inline-size: 100%;
                min-block-size: 48px;
                padding: 8px 10px;
                border: none;
                border-radius: var(--md-sys-shape-corner-medium, 12px);
                background: transparent;
                color: inherit;
                font: inherit;
                text-align: start;
                cursor: pointer;
            }

            .result:hover,
            .result[data-active] {
                background: var(--md-sys-color-surface-container-highest);
            }

            .meta {
                display: flex;
                flex: 1 1 auto;
                flex-direction: column;
                min-inline-size: 0;
            }

            .title {
                overflow-wrap: anywhere;
                font-size: var(--md-sys-typescale-body-medium-size, 14px);
            }

            .subtitle {
                overflow-wrap: anywhere;
                font-size: var(--md-sys-typescale-body-small-size, 12px);
                color: var(--md-sys-color-on-surface-variant);
            }

            .empty {
                margin: 0;
                padding: 12px 10px;
                font-size: var(--md-sys-typescale-body-medium-size, 14px);
                color: var(--md-sys-color-on-surface-variant);
            }
        `,
    ];

    declare geocoder?: TodayGeocoder;
    readonly #lookup = new TodaySearch();
    #places: readonly SearchResult[] = [];
    #failed = false;

    declare manifest: Manifest | null;
    declare locale: ViewerLocale;
    declare query: string;
    declare open: boolean;
    declare activeIndex: number;

    constructor() {
        super();
        this.manifest = null;
        this.locale = DEFAULT_LOCALE;
        this.query = '';
        this.open = false;
        this.activeIndex = -1;
    }

    override disconnectedCallback(): void {
        this.#lookup.cancel();
        this.open = false;
        super.disconnectedCallback();
    }

    protected override willUpdate(changed: PropertyValues): void {
        if (['query', 'open', 'locale', 'manifest', 'geocoder'].some((key) => changed.has(key))) {
            this.#refreshPlaces();
        }
    }

    #refreshPlaces(): void {
        this.#lookup.cancel();
        this.#places = [];
        this.#failed = false;
        const query = this.query.trim();
        if (!this.open || query.length < 3 || !this.manifest || !this.geocoder) {
            return;
        }
        const { bounds, mapbox } = this.manifest.city;
        this.#lookup.schedule(this.geocoder, { query, bounds, token: mapbox.publicToken, locale: this.locale }, (places, failed) => {
            this.#places = places.map((place) => ({ ...place, kind: 'today', icon: 'place' }));
            this.#failed = failed;
            this.requestUpdate();
        });
    }

    #results(): readonly SearchResult[] {
        return this.manifest === null ? [] : searchManifest(this.manifest, this.query, this.locale);
    }

    #onInput(event: Event): void {
        const target = event.target as HTMLInputElement;
        this.query = target.value;
        this.open = this.query.trim() !== '';
        this.activeIndex = -1;
    }

    #onFocus(): void {
        if (this.query.trim() !== '') {
            this.open = true;
        }
    }

    #onClear(): void {
        this.query = '';
        this.open = false;
        this.activeIndex = -1;
        this.renderRoot.querySelector('input')?.focus();
    }

    #pick(result: SearchResult): void {
        this.open = false;
        this.activeIndex = -1;
        this.dispatchEvent(new CustomEvent('hcm-search-select', { detail: { result }, bubbles: true, composed: true }));
    }

    #onKeydown(event: KeyboardEvent): void {
        if (event.key === 'Escape') {
            this.open = false;
            this.activeIndex = -1;
            return;
        }
        const results = [...this.#results(), ...this.#places];
        if (!this.open || results.length === 0) {
            return;
        }
        this.#handleListKey(event, results);
    }

    #pickActive(results: readonly SearchResult[]): void {
        const picked = results[Math.max(0, this.activeIndex)];
        if (picked !== undefined) {
            this.#pick(picked);
        }
    }

    #handleListKey(event: KeyboardEvent, results: readonly SearchResult[]): void {
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            this.activeIndex = (this.activeIndex + 1) % results.length;
            return;
        }
        if (event.key === 'ArrowUp') {
            event.preventDefault();
            this.activeIndex = (this.activeIndex - 1 + results.length) % results.length;
            return;
        }
        if (event.key === 'Enter') {
            event.preventDefault();
            this.#pickActive(results);
        }
    }

    #renderResult(result: SearchResult, index: number): TemplateResult {
        const active = index === this.activeIndex;
        return html`<div
            role="option"
            id=${optionId(index)}
            class="result"
            aria-selected=${active ? 'true' : 'false'}
            ?data-active=${active}
            @click=${() => {
                this.#pick(result);
            }}
        >
            <hcm-icon name=${result.icon}></hcm-icon>
            <span class="meta">
                <span class="title">${result.title}</span>
                <span class="subtitle">${result.subtitle}</span>
            </span>
        </div>`;
    }

    #renderList(results: readonly SearchResult[]): TemplateResult {
        if (results.length === 0 && this.#places.length === 0) {
            return html`<div id=${LISTBOX_ID} class="results" role="status">
                <p class="empty">${translate(this.locale, this.#failed ? 'search.todayFailed' : 'search.empty')}</p>
            </div>`;
        }
        return html`<div class="results">
            <div id=${LISTBOX_ID} role="listbox" aria-label=${translate(this.locale, 'search.results')}>
                ${results.map((result, index) => this.#renderResult(result, index))} ${this.#renderPlaces(results.length)}
            </div>
            ${this.#failed ? html`<p role="status">${translate(this.locale, 'search.todayFailed')}</p>` : nothing}
        </div>`;
    }

    #renderPlaces(offset: number): TemplateResult {
        if (this.#places.length === 0) {
            return EMPTY;
        }
        const title = translate(this.locale, 'search.today');
        return html`<div role="group" aria-label=${title}>
            <div>${title}</div>
            ${this.#places.map((place, index) => this.#renderResult(place, offset + index))}
        </div>`;
    }

    /** The id of the option the arrows reached, which the combobox names; none while the list is closed. */
    #activeId(): string | typeof nothing {
        return this.open && this.activeIndex >= 0 ? optionId(this.activeIndex) : nothing;
    }

    override render(): TemplateResult {
        const results = this.open ? this.#results() : [];
        const label = translate(this.locale, 'search.label');
        return html`<div class="box">
            <div class="field">
                <hcm-icon name="search"></hcm-icon>
                <input
                    type="search"
                    role="combobox"
                    autocomplete="off"
                    .value=${this.query}
                    aria-label=${label}
                    aria-expanded=${this.open ? 'true' : 'false'}
                    aria-controls=${LISTBOX_ID}
                    aria-activedescendant=${this.#activeId()}
                    placeholder=${translate(this.locale, 'search.placeholder')}
                    @input=${this.#onInput}
                    @focus=${this.#onFocus}
                    @keydown=${this.#onKeydown}
                />
                ${
                    this.query === ''
                        ? nothing
                        : html`<button
                              type="button"
                              class="clear"
                              aria-label=${translate(this.locale, 'search.clear')}
                              @click=${this.#onClear}
                          >
                              <hcm-icon name="close"></hcm-icon>
                          </button>`
                }
            </div>
            ${this.open ? this.#renderList(results) : nothing}
        </div>`;
    }
}

/** Registers `<hcm-search>` once (idempotent). */
export function defineHcmSearch(registry: CustomElementRegistry = customElements): void {
    defineOnce(registry, HCM_SEARCH_TAG, HcmSearch);
}
