/**
 * `<hcm-place-search>`: the georeferencer's Find a place (live use, 2026-12-02: there was no way to find a street on the reference
 * map). A name typed and Find pressed asks Mapbox's forward geocoder within the city (`search`, the page's intent); each place found
 * is a button that takes the map there (`hcm-place` with its `center`). Asked on Find only, never per key: every request is a cost.
 * The answers are shown, never stored (Mapbox's terms for temporary geocoding).
 */
import type { UiLocale } from '@hcm/shared';
import { LitElement, css, html, nothing, type TemplateResult } from 'lit';

import { defineHcmButton } from '../../components/button.js';
import { defineOnce, emit } from '../../components/internal.js';
import { baseStyles, focusRing, typeStyles, visuallyHidden } from '../../components/styles.js';
import { contentText } from '../shell/text.js';
import type { PlaceFoundPort } from './georef-port.js';

const HCM_PLACE_SEARCH_TAG = 'hcm-place-search';

type Status = 'idle' | 'searching' | 'found' | 'none' | 'failed';

export class HcmPlaceSearch extends LitElement {
    static override readonly properties = {
        locale: { type: String },
        search: { attribute: false },
        status: { state: true },
        places: { state: true },
    };

    static override readonly styles = [
        baseStyles,
        focusRing,
        typeStyles,
        visuallyHidden,
        css`
            :host {
                display: block;
            }

            form {
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
                align-items: center;
            }

            label {
                display: grid;
                flex: 1 1 10rem;
            }

            input {
                box-sizing: border-box;
                min-block-size: 56px;
                padding-inline: 16px;
                border: 1px solid var(--md-sys-color-outline);
                border-radius: var(--md-sys-shape-corner-medium);
                background: transparent;
                color: inherit;
                font: inherit;
            }

            input:focus-visible {
                outline-offset: 0;
            }

            input::placeholder {
                color: var(--md-sys-color-on-surface-variant, CanvasText);
                opacity: 1;
            }

            /* Rows 8 px apart: a 40 px button's 48 px touch target would overlap the next row's at 4 px (two places found). */
            ul {
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
                margin: 8px 0 0;
                padding: 0;
                list-style: none;
            }

            p {
                margin: 8px 0 0;
            }
        `,
    ];

    declare locale: UiLocale;
    /** The page's search (the georeferencer's `searchPlaces`); none: the box is off. */
    declare search: ((query: string, signal: AbortSignal) => Promise<readonly PlaceFoundPort[]>) | undefined;
    declare status: Status;
    declare places: readonly PlaceFoundPort[];
    #query = '';
    #request: AbortController | null = null;

    constructor() {
        super();
        this.locale = 'ro';
        this.search = undefined;
        this.status = 'idle';
        this.places = [];
    }

    override disconnectedCallback(): void {
        this.#request?.abort();
        super.disconnectedCallback();
    }

    /** Find: the typed name asked within the city; an older answer still on its way is dropped. */
    readonly #submit = (event: SubmitEvent): void => {
        event.preventDefault();
        this.#find();
    };

    /** The typed name, trimmed ('' without a box). */
    #typed(): string {
        return (this.renderRoot.querySelector('input')?.value ?? '').trim();
    }

    #find(): void {
        const query = this.#typed();
        const search = this.search;
        if (query === '' || search === undefined) {
            return;
        }
        this.#request?.abort();
        const request = new AbortController();
        this.#request = request;
        this.#query = query;
        this.status = 'searching';
        void search(query, request.signal).then(
            (places) => {
                this.#answer(request, places, places.length === 0 ? 'none' : 'found');
            },
            () => {
                this.#answer(request, [], 'failed');
            },
        );
    }

    #answer(request: AbortController, places: readonly PlaceFoundPort[], status: Status): void {
        if (request === this.#request && !request.signal.aborted) {
            this.places = places;
            this.status = status;
        }
    }

    #go(place: PlaceFoundPort): void {
        emit(this, 'hcm-place', { center: place.center });
        this.places = [];
        this.status = 'idle';
    }

    #note(): TemplateResult {
        const keys = {
            searching: 'adminContent.georef.place.searching',
            none: 'adminContent.georef.place.none',
            failed: 'adminContent.georef.place.failed',
        } as const;
        const status = this.status;
        if (status === 'idle' || status === 'found') {
            return html``;
        }
        return html`<p data-state=${status}>${contentText(this.locale, keys[status], { query: this.#query })}</p>`;
    }

    override render(): TemplateResult {
        const locale = this.locale;
        return html`<form role="search" @submit=${this.#submit}>
                <label
                    ><span class="visually-hidden">${contentText(locale, 'adminContent.georef.place.label')}</span>
                    <input
                        type="search"
                        autocomplete="off"
                        spellcheck="false"
                        placeholder=${contentText(locale, 'adminContent.georef.place.label')}
                        ?disabled=${this.search === undefined}
                    />
                </label>
                <hcm-button
                    variant="tonal"
                    icon="search"
                    ?disabled=${this.search === undefined}
                    @click=${() => {
                        this.#find();
                    }}
                    >${contentText(locale, 'adminContent.georef.place.find')}</hcm-button
                >
            </form>
            <div role="status">${this.#note()}</div>
            ${
                this.places.length === 0
                    ? nothing
                    : html`<ul aria-label=${contentText(locale, 'adminContent.georef.place.results')}>
                          ${this.places.map(
                              (place) =>
                                  html`<li>
                                      <hcm-button
                                          variant="text"
                                          @click=${() => {
                                              this.#go(place);
                                          }}
                                          >${place.subtitle === '' ? place.title : `${place.title}, ${place.subtitle}`}</hcm-button
                                      >
                                  </li>`,
                          )}
                      </ul>`
            }`;
    }
}

export function defineHcmPlaceSearch(registry: CustomElementRegistry = customElements): void {
    defineHcmButton(registry);
    defineOnce(registry, HCM_PLACE_SEARCH_TAG, HcmPlaceSearch);
}

declare global {
    interface HTMLElementTagNameMap {
        'hcm-place-search': HcmPlaceSearch;
    }
}
