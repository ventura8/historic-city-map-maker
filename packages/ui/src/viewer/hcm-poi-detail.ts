/**
 * `<hcm-poi-detail>`: the details of a point of interest inside the detail sheet (PLAN Addendum 3, scenario V24):
 * its category (icon and colour), years, the Markdown-subset description walked into DOM nodes (markup stays text),
 * its links and the thumbnails of its photos; a thumbnail fires `hcm-photo-select` to open that photo. M27
 * (`docs/research/M27-lost-streets.md`): its sources, as text: the historical layer it was traced on (`sourceLayer`, looked
 * up in `layers`; an unknown id says nothing) and the credit of its category's data (`attribution`). M17 §12
 * (`docs/research/M17-stories.md`): its Media, one chip per kind that has any (Maps, Aerial, Exterior, Interior, from
 * `placeMedia`); a photo's thumbnail fires `hcm-photo-select`, a map's button `hcm-layer-show` (switch it on and fit it),
 * and a map picture's button (a scan that is not on the map) `hcm-photo-select`, which opens it full size.
 */
import {
    DEFAULT_LOCALE,
    isFeaturedPoi,
    localized,
    placeMedia,
    placeMediaKinds,
    shownLanguage,
    translate,
    type Layer,
    type ViewerLocale,
    type Photo,
    type PlaceMedia,
    type PlaceMediaKind,
    type Poi,
    type UnplacedPhoto,
    type PoiCategory,
} from '@hcm/shared';
import { LitElement, css, html, nothing, type TemplateResult } from 'lit';

import { EMPTY } from './empty.js';
import { externalLink, renderMarkdown } from './markdown.js';
import { creditLine } from './photo-rights.js';
import { opacitySlider } from './timeline-opacity-card.js';
import { renderCategory, renderExtraCategories } from './poi-category.js';
import { placeFacts } from './poi-facts.js';
import { planItems } from './place-plans.js';
import { resolveAssetUrl } from './services.js';
import { fallbackNote } from './fallback-note.js';
import { baseStyles, detailStyles } from './shared-styles.js';
import { localizedText, placeYearsText } from './text.js';

export const HCM_POI_DETAIL_TAG = 'hcm-poi-detail';

/** M17 §12: the viewer-internal event asking to show a place's map (switched on, at its year, fitted). */
/** Takes the place's plan off the map (the store's `toggleOverlay` of the plan, off). */
function planVisibilityEvent(id: string, visible: boolean): CustomEvent<{ readonly id: string; readonly visible: boolean }> {
    return new CustomEvent('hcm-overlay-visibility', { bubbles: true, composed: true, detail: { id, visible } });
}

function layerShowEvent(layerId: string): CustomEvent<{ readonly layerId: string }> {
    return new CustomEvent('hcm-layer-show', { bubbles: true, composed: true, detail: { layerId } });
}

/** The viewer-internal event asking to open a photo. */
export function photoSelectEvent(photoId: string): CustomEvent<{ readonly photoId: string }> {
    return new CustomEvent('hcm-photo-select', { bubbles: true, composed: true, detail: { photoId } });
}

export class HcmPoiDetail extends LitElement {
    static override readonly properties = {
        poi: { attribute: false },
        category: { attribute: false },
        extraCategories: { attribute: false },
        thumbnail: { attribute: false },
        planId: { attribute: false },
        planOpacity: { attribute: false },
        layers: { attribute: false },
        photos: { attribute: false },
        pois: { attribute: false },
        locale: { type: String },
        manifestUrl: { type: String, attribute: 'manifest-url' },
        mediaKind: { state: true },
        planLevel: { state: true },
    };

    static override readonly styles = [
        baseStyles,
        detailStyles,
        css`
            :host {
                display: block;
            }

            .category {
                display: flex;
                align-items: center;
                gap: 8px;
            }

            .extra-categories {
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
                margin: 0;
                padding: 0;
                list-style: none;
            }

            .details .extra-categories li + li {
                margin-block-start: 0;
            }

            .swatch {
                display: inline-grid;
                place-items: center;
                inline-size: 32px;
                block-size: 32px;
                border-radius: var(--md-sys-shape-corner-full);
                background: var(--hcm-poi-color, var(--md-sys-color-primary));
                color: var(--md-sys-color-on-primary);
            }

            .thumbs {
                display: grid;
                grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
                gap: 8px;
            }

            /* The grid's gap spaces the thumbnails: the detail lists' 4 px between items would push every later one down. */
            .details .thumbs li + li {
                margin-block-start: 0;
            }

            .thumbs button {
                display: block;
                inline-size: 100%;
                min-block-size: 48px;
                padding: 0;
                border: 0;
                border-radius: var(--md-sys-shape-corner-medium);
                overflow: hidden;
                background: var(--md-sys-color-surface-container-highest);
                cursor: pointer;
            }

            .picture {
                display: block;
                inline-size: 100%;
                max-block-size: 240px;
                object-fit: cover;
                border-radius: var(--md-sys-shape-corner-medium);
            }

            .kinds {
                margin: 0 0 8px;
            }

            .maps button {
                display: flex;
                align-items: center;
                gap: 8px;
                inline-size: 100%;
                min-block-size: 48px;
                padding-inline: 12px;
                border: 1px solid var(--md-sys-color-outline-variant);
                border-radius: var(--md-sys-shape-corner-medium);
                background: var(--md-sys-color-surface-container-high);
                color: var(--md-sys-color-on-surface);
                font: inherit;
                text-align: start;
                cursor: pointer;
            }

            .maps img {
                flex: none;
                inline-size: 40px;
                block-size: 40px;
                margin-block: 4px;
                object-fit: cover;
                border-radius: var(--md-sys-shape-corner-small);
            }

            .thumbs img {
                display: block;
                inline-size: 100%;
                aspect-ratio: 1;
                object-fit: cover;
            }
        `,
    ];

    declare poi: Poi | null;
    declare category: PoiCategory | null;
    /** Additional categories merged in from duplicate places. */
    declare extraCategories: readonly PoiCategory[];
    /** M31: a Wikipedia article's free thumbnail (relative to the manifest), shown above its text; null for none. */
    declare thumbnail: string | null;
    /** The place plan shown on the map from this card, if any, and its opacity (0-1). */
    declare planId?: string;
    declare planOpacity: number;
    /** M27: the manifest's layers, where `sourceLayer` is looked up. */
    declare layers: readonly Layer[];
    /** The manifest's photos and map pictures; the POI's `photoIds` are looked up here (unknown ids are skipped). */
    declare photos: readonly (Photo | UnplacedPhoto)[];
    /** M17 §13: the manifest's places, where the facts' related places are looked up. */
    declare pois: readonly Poi[];
    declare locale: ViewerLocale;
    declare manifestUrl: string;
    /** The Media chip chosen; null: the first kind the place has. */
    declare mediaKind: PlaceMediaKind | null;
    /** M17 §14: the plan level chosen; null: the lowest. */
    declare planLevel: number | null;

    constructor() {
        super();
        this.poi = null;
        this.category = null;
        this.extraCategories = [];
        this.thumbnail = null;
        this.planOpacity = 1;
        this.layers = [];
        this.photos = [];
        this.pois = [];
        this.locale = DEFAULT_LOCALE;
        this.manifestUrl = '';
        this.mediaKind = null;
        this.planLevel = null;
    }

    override willUpdate(changed: Map<PropertyKey, unknown>): void {
        if (changed.has('poi')) {
            this.mediaKind = null;
            this.planLevel = null;
        }
        if (changed.has('planId') && this.planId !== undefined) {
            this.#selectPlanTab();
        }
    }

    #selectPlanTab(): void {
        const plan = this.layers.find((layer) => layer.id === this.planId);
        const level = plan?.level;
        this.mediaKind = level === undefined ? 'maps' : 'plans';
        this.planLevel = level?.order ?? null;
    }

    override render(): TemplateResult {
        const poi = this.poi;
        if (poi === null) {
            return EMPTY;
        }
        const years = placeYearsText(poi, this.locale);
        return html`<div class="details" ?data-featured=${isFeaturedPoi(poi)}>
            <hcm-favorite-star row kind="poi" item-id=${poi.id} .locale=${this.locale}></hcm-favorite-star>
            ${renderCategory(this.category, this.locale)} ${renderExtraCategories(this.extraCategories, this.locale)} ${this.#thumbnail()}
            ${this.#currentName(poi)} ${years === null ? nothing : html`<p class="years">${years}</p>`}
            ${
                poi.description === undefined
                    ? nothing
                    : html`<div class="description" lang=${shownLanguage(poi.description, this.locale)}>
                          ${renderMarkdown(localizedText(poi.description, this.locale))}
                      </div>`
            }
            ${fallbackNote(poi.title, this.locale)} ${creditLine(poi.credit, this.locale)} ${this.#facts(poi)} ${this.#sources(poi)}
            ${this.#links(poi)} ${this.#media(poi)}
        </div>`;
    }

    /** M17 §13: the place's facts; a related place fires `hcm-poi-select`. */
    #facts(poi: Poi): TemplateResult {
        return placeFacts(poi, this.pois, this.locale, (poiId) => {
            this.dispatchEvent(new CustomEvent('hcm-poi-select', { bubbles: true, composed: true, detail: { poiId } }));
        });
    }

    /** M31: the article's picture, decorative (its title is the sheet's heading). */
    #thumbnail(): TemplateResult {
        const src = this.thumbnail === null ? null : resolveAssetUrl(this.thumbnail, this.manifestUrl, document.baseURI);
        return src === null ? EMPTY : html`<img class="picture" src=${src} alt="" loading="lazy" decoding="async" />`;
    }

    /** M27: the street's current name when it was renamed rather than demolished. */
    #currentName(poi: Poi): TemplateResult {
        if (poi.currentName === undefined) {
            return EMPTY;
        }
        return html`<p class="current-name" lang=${shownLanguage(poi.currentName, this.locale)}>
            ${translate(this.locale, 'poi.currentName', { name: localizedText(poi.currentName, this.locale) })}
        </p>`;
    }

    /** M27: the layer the place was traced on and its category's data credit, each a line of text; none, nothing. */
    #sources(poi: Poi): TemplateResult {
        const layer = this.layers.find((candidate) => candidate.id === poi.sourceLayer);
        const attribution = this.category?.attribution;
        const lines = [
            ...(layer === undefined ? [] : [translate(this.locale, 'poi.sourceLayer', { layer: localized(layer.label, this.locale) })]),
            ...(attribution === undefined ? [] : [translate(this.locale, 'layers.attribution', { attribution })]),
        ];
        if (lines.length === 0) {
            return EMPTY;
        }
        return html`<section class="sources">
            <h3>${translate(this.locale, 'poi.sources')}</h3>
            <ul>
                ${lines.map((line) => html`<li>${line}</li>`)}
            </ul>
        </section>`;
    }

    #links(poi: Poi): TemplateResult {
        if (poi.links.length === 0) {
            return EMPTY;
        }
        return html`<section>
            <h3>${translate(this.locale, 'poi.links')}</h3>
            <ul>
                ${poi.links.map((link) => html`<li>${externalLink(link.url, link.label)}</li>`)}
            </ul>
        </section>`;
    }

    /** M17 §12: the place's media by kind; nothing when it has none. */
    #media(poi: Poi): TemplateResult {
        const media = placeMedia(poi, { layers: this.layers, photos: this.photos });
        const kinds = placeMediaKinds(media);
        const first = kinds[0];
        if (first === undefined) {
            return EMPTY;
        }
        const kind = this.mediaKind !== null && kinds.includes(this.mediaKind) ? this.mediaKind : first;
        return html`<section class="media">
            <h3>${translate(this.locale, 'poi.media')}</h3>
            ${this.#kinds(kinds, kind)} ${this.#items(media, kind)}
        </section>`;
    }

    #kinds(kinds: readonly PlaceMediaKind[], chosen: PlaceMediaKind): TemplateResult {
        // The kit's segmented button: a bare radio drew no border a visitor could see and was a 13 px target (the tour).
        const options = kinds.map((kind) => ({ value: kind, label: translate(this.locale, `poi.media.${kind}`) }));
        const choose = (event: CustomEvent<{ value: PlaceMediaKind }>): void => {
            this.mediaKind = event.detail.value;
        };
        return html`<hcm-segmented-button
            class="kinds"
            .options=${options}
            .value=${chosen}
            .label=${translate(this.locale, 'poi.media')}
            @hcm-change=${choose}
        ></hcm-segmented-button>`;
    }

    #items(media: PlaceMedia, kind: PlaceMediaKind): TemplateResult {
        if (kind === 'plans') {
            return planItems({
                levels: media.plans,
                chosen: this.planLevel,
                locale: this.locale,
                choose: (order) => {
                    this.#chooseLevel(media.plans, order);
                },
                plan: (layer) => this.#map(layer),
                photo: (photo) => this.#thumb(photo),
            });
        }
        if (kind === 'maps') {
            return html`<ul class="maps">
                ${media.maps.map((layer) => this.#map(layer))} ${media.pictures.map((photo) => this.#picture(photo))}
            </ul>`;
        }
        return html`<ul class="thumbs">
            ${media[kind].map((photo) => this.#thumb(photo))}
        </ul>`;
    }

    /**
     * A level chosen is a level shown (the owner, 2027-01-01): its first plan goes on the map. From one floor to another the
     * view stays where it is, so the two can be compared; with no floor on the map, also the level already marked shows its plan
     * and the map moves to it.
     */
    #chooseLevel(levels: PlaceMedia['plans'], order: number): void {
        this.planLevel = order;
        const shown = levels.find((level) => level.layers.some((layer) => layer.id === this.planId));
        const plans = shown?.order === order ? [] : levels.filter((level) => level.order === order).flatMap((level) => level.layers);
        for (const { id } of plans.slice(0, 1)) {
            this.dispatchEvent(shown === undefined ? layerShowEvent(id) : planVisibilityEvent(id, true));
        }
    }

    #map(layer: Layer): TemplateResult {
        const title = localized(layer.label, this.locale);
        const shown = this.planId === layer.id;
        const action = translate(this.locale, shown ? 'poi.hideMap' : 'poi.openMap', { title });
        // A toggle (the owner, 2026-12-09): pressed while the plan is on the map, and a second press hides it.
        const toggle = (): void => {
            this.dispatchEvent(shown ? planVisibilityEvent(layer.id, false) : layerShowEvent(layer.id));
        };
        return html`<li>
            <button type="button" aria-label=${action} aria-pressed=${shown ? 'true' : 'false'} @click=${toggle}>
                <hcm-icon name="map"></hcm-icon><span>${title} · ${String(layer.year)}</span>
            </button>
            ${shown ? opacitySlider(this, { ids: [layer.id], percent: Math.round(this.planOpacity * 100), name: title }, this.locale) : nothing}
        </li>`;
    }

    /** A scanned map of the place that is not on the map: its small picture, title and years. */
    #picture(photo: Photo | UnplacedPhoto): TemplateResult {
        const years = [photo.year, photo.yearEnd].filter((year) => year !== undefined).join('–');
        const title = localizedText(photo.title, this.locale);
        return this.#photoButton(photo, html`<span>${[title, years].filter((part) => part !== '').join(' · ')}</span>`);
    }

    #thumb(photo: Photo | UnplacedPhoto): TemplateResult {
        return this.#photoButton(photo, EMPTY);
    }

    #photoButton(photo: Photo | UnplacedPhoto, text: TemplateResult): TemplateResult {
        const title = localizedText(photo.title, this.locale);
        const src = resolveAssetUrl(photo.image.thumb, this.manifestUrl, document.baseURI) ?? '';
        const select = (): void => {
            this.dispatchEvent(photoSelectEvent(photo.id));
        };
        return html`<li>
            <button type="button" aria-label=${translate(this.locale, 'poi.openPhoto', { title })} @click=${select}>
                <img src=${src} alt="" loading="lazy" decoding="async" />${text}
            </button>
        </li>`;
    }
}

/** Registers `<hcm-poi-detail>` once; calling it again is a no-op. */
export function defineHcmPoiDetail(registry: CustomElementRegistry = customElements): void {
    if (registry.get(HCM_POI_DETAIL_TAG) === undefined) {
        registry.define(HCM_POI_DETAIL_TAG, HcmPoiDetail);
    }
}

declare global {
    interface HTMLElementTagNameMap {
        'hcm-poi-detail': HcmPoiDetail;
    }
}
