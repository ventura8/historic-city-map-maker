/**
 * Styles shared by the viewer elements. Colours come only from the M3 `--md-sys-color-*` tokens the city's manifest
 * carries, shapes and type from the M3 system tokens: `<hcm-map-viewer>` applies them all on connect, before its first
 * render (the baseline theme until a manifest arrives), so the `--md-sys-*` and `--md-ref-*` names carry no fallback,
 * as in the kit; `test/viewer/theme-tokens.test.ts` checks that every one the viewer names is set.
 */
import { css } from 'lit';

import { focusRing } from '../components/styles.js';

export const baseStyles = css`
    :host {
        font-family: var(--md-ref-typeface-plain);
        color: var(--md-sys-color-on-surface);
    }

    ${focusRing}

    a {
        color: var(--md-sys-color-primary);
    }

    h2,
    h3,
    p {
        margin: 0;
    }

    h2 {
        font-size: var(--md-sys-typescale-title-large-size);
        line-height: var(--md-sys-typescale-title-large-line-height);
        font-weight: var(--md-sys-typescale-emphasized-title-large-weight);
    }

    h3 {
        font-size: var(--md-sys-typescale-title-medium-size);
        line-height: var(--md-sys-typescale-title-medium-line-height);
        font-weight: var(--md-sys-typescale-emphasized-title-medium-weight);
        letter-spacing: var(--md-sys-typescale-title-medium-tracking);
    }

    ul {
        margin: 0;
        padding: 0;
        list-style: none;
    }

    [hidden] {
        display: none !important;
    }
`;

/** The docked (standard) side sheet: a pane next to the map, with its own heading and close button. */
export const sheetStyles = css`
    .docked {
        display: flex;
        flex-direction: column;
        block-size: 100%;
        box-sizing: border-box;
        background: var(--md-sys-color-surface-container-low);
        border-inline-start: 1px solid var(--md-sys-color-outline-variant);
    }

    .docked > header {
        display: flex;
        align-items: center;
        gap: var(--hcm-space-small);
        padding-block: var(--hcm-space-medium);
        padding-inline: 24px var(--hcm-space-medium);
    }

    .docked > header > h2 {
        flex: 1;
        min-inline-size: 0;
        overflow-wrap: anywhere;
    }

    .docked > .body {
        flex: 1;
        overflow: hidden auto;

        /* M3 thin scrollbar: thin, themed with the tokens (light and dark follow them), rounded where the engine draws it. */
        scrollbar-width: thin;
        scrollbar-color: var(--md-sys-color-outline-variant) transparent;
        padding-block: 0 24px;
        padding-inline: 24px;
    }

    .sheet-title {
        overflow-wrap: anywhere;
    }
`;

/** Labelled sections of a detail sheet (links, photos, credits). */
export const detailStyles = css`
    .details {
        display: flex;
        flex-direction: column;
        gap: var(--hcm-space-large);
        font-size: var(--md-sys-typescale-body-large-size);
        line-height: var(--md-sys-typescale-body-large-line-height);
        overflow-wrap: anywhere;
    }

    .details section {
        display: flex;
        flex-direction: column;
        gap: var(--hcm-space-small);
    }

    .details :where(ul:not(.rows)) > li + li {
        margin-block-start: 4px;
    }

    /*
     * A link of a list, or a link alone on its line (p.link: Street View, Suggest a correction), is a target of its own: 48 px
     * tall like every touch target (a link inside a sentence is exempt). The Pixel Tablet found the two lone links 19 px tall.
     */
    .details li > a,
    .details .link > a {
        display: inline-flex;
        align-items: center;
        min-block-size: 48px;
    }

    /* A lone link and the hint on how to use it: one under the other, the hint never on the link's own line. */
    .details p.link {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
    }

    .details p.link > small {
        color: var(--md-sys-color-on-surface-variant);
        font-size: var(--md-sys-typescale-body-small-size);
        line-height: var(--md-sys-typescale-body-small-line-height);
    }

    /* A sheet's first line: what the item is (category, years, its main action), the favourite star at its end. */
    .lead-line {
        display: flex;
        gap: var(--hcm-space-small);
        align-items: center;
        justify-content: space-between;
        min-block-size: 48px;
    }

    .lead-line > :not(hcm-favorite-star) {
        min-inline-size: 0;
    }

    .lead-line > hcm-favorite-star {
        margin-inline-start: auto;
    }

    .years {
        color: var(--md-sys-color-primary);
        font-size: var(--md-sys-typescale-title-medium-size);
        line-height: var(--md-sys-typescale-title-medium-line-height);
        font-weight: var(--md-sys-typescale-emphasized-title-medium-weight);
    }

    .supporting {
        color: var(--md-sys-color-on-surface-variant);
        font-size: var(--md-sys-typescale-body-medium-size);
        line-height: var(--md-sys-typescale-body-medium-line-height);
    }

    .note {
        padding: var(--hcm-space-small) var(--hcm-space-medium);
        border-radius: var(--md-sys-shape-corner-large);
        background: var(--md-sys-color-secondary-container);
        color: var(--md-sys-color-on-secondary-container);
        font-size: var(--md-sys-typescale-body-medium-size);
        line-height: var(--md-sys-typescale-body-medium-line-height);
    }
`;

/**
 * M3 Expressive's segmented list: rows 2 px apart on their own surface, large corners outside and extra-small ones between
 * them, and a row's corners grow while it is pressed. `ul.rows` holds `li`s; a row that opens something is a `.row`
 * button filling its `li`. A surface of another tone sets `--hcm-row-color`.
 */
export const rowStyles = css`
    .rows {
        display: grid;
        gap: 2px;
    }

    .rows > li {
        display: flex;
        align-items: center;
        box-sizing: border-box;
        min-inline-size: 0;
        min-block-size: 56px;
        margin: 0;
        border-radius: var(--md-sys-shape-corner-extra-small);
        background: var(--hcm-row-color, var(--md-sys-color-surface-container-high));
        overflow-wrap: anywhere;
        transition: border-radius var(--md-sys-motion-spring-fast-spatial-duration) var(--md-sys-motion-spring-fast-spatial-easing);
    }

    .rows > li:first-child {
        border-start-start-radius: var(--md-sys-shape-corner-large);
        border-start-end-radius: var(--md-sys-shape-corner-large);
    }

    .rows > li:last-child {
        border-end-start-radius: var(--md-sys-shape-corner-large);
        border-end-end-radius: var(--md-sys-shape-corner-large);
    }

    .rows > li:has(> .row:active) {
        border-radius: var(--md-sys-shape-corner-large);
    }

    /* A row of words alone, or one whose link is its only content. */
    .rows > li.words,
    .rows > li > a {
        padding: var(--hcm-space-medium) var(--hcm-space-large);
    }

    .rows > li > a {
        flex: 1;
        box-sizing: border-box;
        min-block-size: 56px;
        border-radius: inherit;
    }

    .row {
        display: flex;
        flex: 1;
        gap: var(--hcm-space-large);
        align-items: center;
        box-sizing: border-box;
        min-inline-size: 0;
        min-block-size: 56px;
        padding: var(--hcm-space-small) var(--hcm-space-large);
        border: 0;
        border-radius: inherit;
        background: none;
        color: inherit;
        font: inherit;
        text-align: start;
        overflow-wrap: anywhere;
        cursor: pointer;
    }

    /* A row that opens nothing (a photo with no place yet). */
    .row.still {
        cursor: auto;
    }

    .row:not(.still):hover {
        background: color-mix(in srgb, currentcolor calc(var(--md-sys-state-hover-state-layer-opacity) * 100%), transparent);
    }

    .row:not(.still):active {
        background: color-mix(in srgb, currentcolor calc(var(--md-sys-state-pressed-state-layer-opacity) * 100%), transparent);
    }

    /* The ring is drawn inside the row: outside it would lie under the next one. */
    .rows .row:focus-visible,
    .rows > li > a:focus-visible {
        outline-offset: calc(-1 * var(--hcm-focus-ring-width, var(--md-sys-state-focus-indicator-thickness)));
    }

    .row > img,
    .row > .picture-slot {
        display: grid;
        flex: none;
        place-items: center;
        inline-size: 56px;
        block-size: 56px;
        border-radius: var(--md-sys-shape-corner-medium);
        object-fit: cover;
        background: var(--md-sys-color-surface-container-highest);
    }

    .row hcm-icon {
        flex: none;
        color: var(--md-sys-color-on-surface-variant);
    }

    .row-text {
        display: grid;
        flex: 1;
        min-inline-size: 0;
    }

    .row-title {
        font-size: var(--md-sys-typescale-body-large-size);
        line-height: var(--md-sys-typescale-body-large-line-height);
    }

    .row-note {
        color: var(--md-sys-color-on-surface-variant);
        font-size: var(--md-sys-typescale-body-medium-size);
        line-height: var(--md-sys-typescale-body-medium-line-height);
    }

    @media (prefers-reduced-motion: reduce) {
        .rows > li {
            transition: none;
        }
    }
`;
