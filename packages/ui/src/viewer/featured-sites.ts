/**
 * The Layers panel's **Featured sites** (the owner, 2027-01-01): the switch of their pins, and the places themselves in a
 * list under its name, collapsed until the visitor opens it. A place of the list fires `hcm-featured-open` (`{poiId}`): the
 * map goes to it and its page opens.
 */
import { isFeaturedPoi, translate, type Manifest, type Poi, type ViewerLocale } from '@hcm/shared';
import { css, html, type TemplateResult } from 'lit';

import { localizedText } from './text.js';

const FEATURED_LIST_ID = 'featured-list';

interface FeaturedSitesView {
    /** The pins are shown; null: no map to show them on, and nothing is offered. */
    readonly shown: boolean | null;
    readonly expanded: boolean;
    readonly onToggle: () => void;
    readonly locale: ViewerLocale;
}

/** The city's featured places by title in `locale`. */
function featuredPlaces(manifest: Manifest, locale: ViewerLocale): readonly { readonly id: string; readonly title: string }[] {
    return (manifest.pois ?? [])
        .filter(isFeaturedPoi)
        .map((poi: Poi) => ({ id: poi.id, title: localizedText(poi.title, locale) }))
        .sort((a, b) => a.title.localeCompare(b.title, locale));
}

function send(host: HTMLElement, name: string, detail: unknown): void {
    host.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true, detail }));
}

/** The row (name, chevron, switch) and its list; nothing for a city without featured places or a page without a map. */
export function featuredSites(host: HTMLElement, manifest: Manifest, view: FeaturedSitesView): TemplateResult {
    const places = featuredPlaces(manifest, view.locale);
    if (view.shown === null || places.length === 0) {
        return html``;
    }
    const label = translate(view.locale, 'layers.featuredSites');
    const onChange = (event: CustomEvent<{ readonly checked: boolean }>): void => {
        event.stopPropagation();
        send(host, 'hcm-featured-sites', event.detail);
    };
    return html`<div class="featured-row">
            <button
                type="button"
                class="featured-toggle interactive"
                aria-expanded=${String(view.expanded)}
                aria-controls=${FEATURED_LIST_ID}
                @click=${view.onToggle}
            >
                <span>${label}</span><hcm-icon name=${view.expanded ? 'expand_less' : 'expand_more'}></hcm-icon>
            </button>
            <hcm-switch compact .checked=${view.shown} .label=${label} @hcm-change=${onChange}></hcm-switch>
        </div>
        <ul class="featured-list rows" id=${FEATURED_LIST_ID} aria-label=${label} ?hidden=${!view.expanded}>
            ${places.map(
                (place) =>
                    html`<li>
                        <button
                            type="button"
                            class="row"
                            data-place=${place.id}
                            @click=${() => {
                                send(host, 'hcm-featured-open', { poiId: place.id });
                            }}
                        >
                            <hcm-icon name="account_balance"></hcm-icon><span>${place.title}</span>
                        </button>
                    </li>`,
            )}
        </ul>`;
}

export const featuredStyles = css`
    .featured-row {
        display: flex;
        gap: var(--hcm-space-medium);
        align-items: center;
        min-block-size: 48px;
    }

    .featured-toggle {
        display: flex;
        flex: 1;
        gap: var(--hcm-space-small);
        align-items: center;
        justify-content: space-between;
        min-inline-size: 0;
        min-block-size: 48px;

        /* The ring's room, taken from the row's own padding: the name starts where the other rows' do. */
        padding: 0 8px;
        margin-inline-start: -8px;
        border: 0;
        border-radius: var(--md-sys-shape-corner-small);
        background: transparent;
        color: inherit;
        font: inherit;
        text-align: start;
        overflow-wrap: anywhere;
        cursor: pointer;
    }

    /* Its whole ring is drawn inside the row, the 6 px one of a TV too: the group clips what reaches past its corners. */
    .featured-toggle:focus-visible {
        outline-offset: calc(-1 * var(--hcm-focus-ring-width, 3px));
    }

    .featured-toggle > hcm-icon {
        flex: none;
        color: var(--md-sys-color-on-surface-variant);
    }

    .featured-list {
        padding: 0;
        margin: 0;
        list-style: none;
    }

    .featured-list[hidden] {
        display: none;
    }
`;
