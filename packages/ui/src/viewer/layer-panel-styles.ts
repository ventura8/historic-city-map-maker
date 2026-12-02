import { css } from 'lit';

export const panelStyles = css`
    :host {
        display: contents;
    }

    .rail {
        position: absolute;
        inset-block-start: var(--hcm-gutter);
        inset-inline-start: var(--hcm-gutter);
        z-index: 20;
        display: flex;
        align-items: center;
        gap: 8px;
        min-block-size: 48px;
        padding-inline: 16px 20px;
        border: 0;
        border-radius: var(--md-sys-shape-corner-large);
        background: var(--md-sys-color-secondary-container);
        color: var(--md-sys-color-on-secondary-container);
        box-shadow: var(--md-sys-elevation-level2);
        font: inherit;
        font-size: var(--md-sys-typescale-label-large-size);
    }

    /*
     * The sticky section header's 48 px (layer-panel-sections.ts) plus 8 px: the scroll padding of the docked pane's
     * scroller and of the modal sheet's (\`--hcm-sheet-scroll-inset\`), so a focused or revealed row is never under it.
     */
    .docked > .body {
        scroll-padding-block-start: 56px;
    }

    hcm-sheet {
        --hcm-sheet-scroll-inset: 56px;
    }

    .content {
        display: flex;
        flex-direction: column;
        gap: 12px;
    }

    .pinned {
        display: flex;
        flex-direction: column;
        gap: 4px;

        /* Compare's 48 px ring reaches 4 px above its 40 px button: inside the strip, not cut by the scroller's edge. */
        padding-block: 4px;
        background: var(--md-sys-color-surface-container-low);

        /*
         * No shadow: the pinned section scrolls with the list everywhere (the owner, 2026-11-22). Sticky in the docked
         * pane, it grew with Map labels and the Photos switch into a collapsible section of 600 px: the rows scrolled
         * under it read as overlapping ones, and a year's revealed layer landed hidden behind it.
         */
        box-shadow: none;
    }

    .empty {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 8px 12px;
        border-radius: var(--md-sys-shape-corner-medium);
        background: var(--md-sys-color-surface-container-high);
        color: var(--md-sys-color-on-surface-variant);
        font-size: var(--md-sys-typescale-body-medium-size);
        line-height: var(--md-sys-typescale-body-medium-line-height);
    }

    .attribution {
        font-size: var(--md-sys-typescale-body-small-size);
        color: var(--md-sys-color-on-surface-variant);
    }

    /*
     * Compare starts at the list rows' inline inset (0, the pane's padding) and keeps the pane's 12 px section gap below:
     * the strip's 4 px row gap plus 8 px, the same space as between the strip and the historical layers (owner, 2026-11-14).
     */
    .compare {
        align-self: flex-start;
        margin-block-end: 8px;
    }

    /* The size, weight and margins are baseStyles' h3 (title small); a list and a paragraph have no margin there. */
    .labels h3 {
        color: var(--md-sys-color-primary);
        line-height: var(--md-sys-typescale-title-small-line-height);
    }

    .labels li {
        display: flex;
        gap: 12px;
        align-items: center;
        justify-content: space-between;

        /* 48 px rows: each switch's 48 px touch target stays its own, none reaches over its neighbour (docs/LESSONS.md 618). */
        min-block-size: 48px;
    }

    .labels p {
        color: var(--md-sys-color-on-surface-variant);
        font-size: var(--md-sys-typescale-body-small-size);
        line-height: var(--md-sys-typescale-body-small-line-height);
    }
`;
