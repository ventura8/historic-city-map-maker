import { css } from 'lit';

export const dateMenuStyles = css`
    /* Over the whole viewer; only the scrim and the menu take the pointer, and only while open. */
    :host {
        position: absolute;
        inset: 0;
        z-index: 40;
        pointer-events: none;
    }

    .scrim {
        position: absolute;
        inset: 0;
        pointer-events: auto;
    }

    /* The dates and the sliders in one row, placed as one box: never over each other; their bottoms aligned (stacked only below). */
    .pair {
        position: absolute;
        display: flex;
        gap: 8px;
        align-items: flex-end;
        box-sizing: border-box;
        max-inline-size: calc(100% - 16px);
        max-block-size: calc(100% - 58px);
        pointer-events: none;
    }

    .menu {
        display: flex;
        flex: 0 1 auto;
        flex-direction: column;
        box-sizing: border-box;
        min-inline-size: 112px;
        max-inline-size: 280px;
        max-block-size: inherit;
        padding: 4px;
        overflow: auto;
        border-radius: var(--md-sys-shape-corner-large);
        background: var(--md-sys-color-surface-container);
        color: var(--md-sys-color-on-surface);
        box-shadow: var(--md-sys-elevation-level2);
        pointer-events: auto;
    }

    /* Beside the sliders the dates keep room for their longest word (PAIR_COLUMN, date-menu-place.ts). */
    .menu:has(+ .side) {
        min-inline-size: 152px;
    }

    .side {
        display: flex;
        flex: 0 1 240px;
        flex-direction: column;
        box-sizing: border-box;

        /* The kit's slider needs about 150 px. */
        min-inline-size: 152px;
        max-block-size: inherit;
        padding: 8px 16px;
        overflow: auto;
        border-radius: var(--md-sys-shape-corner-large);
        background: var(--md-sys-color-surface-container);
        color: var(--md-sys-color-on-surface);
        box-shadow: var(--md-sys-elevation-level2);
        pointer-events: auto;
    }

    /*
     * Too narrow for both side by side (beside a standing timeline on a 320 or 360 px phone): the sliders under the dates,
     * as wide as the room, each column scrolling in its share of the height (the owner, 2026-11-24, §249).
     */
    .pair[data-stacked] {
        flex-direction: column;
        align-items: stretch;
    }

    .pair[data-stacked] > .menu,
    .pair[data-stacked] > .side {
        flex: 0 1 auto;
        min-block-size: 0;
        max-inline-size: none;
    }

    .item {
        display: flex;
        flex: 1 1 auto;
        gap: 12px;
        align-items: center;
        min-block-size: 48px;
        padding-inline: 8px 12px;
        border: 0;
        border-radius: var(--md-sys-shape-corner-medium);
        background: none;
        color: inherit;
        font: inherit;
        text-align: start;
        cursor: pointer;
    }

    /* A mouse gets the state layer alone: the ring is the keyboard's focus. */
    .item:hover {
        background: color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent);
    }

    /* The date under a sliding finger (touchAt) keeps the ring: the finger covers the layer, and lifting it picks that date. */
    .item:focus-visible,
    .item[data-armed] {
        background: color-mix(in srgb, var(--md-sys-color-on-surface) 10%, transparent);
        outline: 2px solid var(--md-sys-color-secondary);
        outline-offset: -2px;
    }

    .text {
        display: grid;
        min-inline-size: 0;
        overflow-wrap: anywhere;
    }

    .date {
        font-size: var(--md-sys-typescale-label-large-size);
        font-weight: var(--md-sys-typescale-emphasized-label-large-weight);
    }

    .label {
        font-size: var(--md-sys-typescale-body-small-size);
        color: var(--md-sys-color-on-surface-variant);
    }

    /* The layer drawn on top among the ticked ones (the owner, 2026-11-22: a tick for every plan that is on). */
    .item[data-front] .label {
        font-weight: var(--md-sys-typescale-emphasized-label-large-weight);
    }

    /* Forced colours drop the menu's fill and shadow: an edge keeps it apart from the map. */
    @media (forced-colors: active) {
        .menu,
        .side {
            border: 1px solid CanvasText;
        }
    }
`;
