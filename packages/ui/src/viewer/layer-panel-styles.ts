import { css } from 'lit';

export const panelStyles = css`
    :host {
        display: contents;

        /* Reserve the whole hit area, including the compact track's 4 px inline and 12 px block insets. */
        --hcm-switch-target: 48px;
    }

    .rail {
        position: absolute;
        inset-block-start: var(--hcm-gutter);
        inset-inline-start: var(--hcm-gutter);
        z-index: 20;
        display: flex;
        align-items: center;
        gap: var(--hcm-space-small);
        min-block-size: 48px;
        padding-inline: var(--hcm-space-large) 20px;
        border: 0;
        border-radius: var(--md-sys-shape-corner-large);
        background: var(--md-sys-color-secondary-container);
        color: var(--md-sys-color-on-secondary-container);
        box-shadow: var(--md-sys-elevation-level2);
        font: inherit;
        font-size: var(--md-sys-typescale-label-large-size);
    }

    /* Keep Reset's 48 px touch target inside the footer while controls scroll past its edge. */
    hcm-sheet > [slot='actions'] {
        margin-block-start: 4px;
    }

    .docked > [slot='actions'] {
        margin: var(--hcm-space-small) 24px;
    }

    /*
     * The sticky section header's 48 px (layer-panel-sections.ts) plus 12 px: the scroll padding of the docked pane's
     * scroller and of the modal sheet's (\`--hcm-sheet-scroll-inset\`), so a focused or revealed row is never under it nor
     * in the band where rows fade (\`--hcm-sticky-inset\`, below).
     */
    .docked > .body {
        scroll-padding-block-start: 60px;
    }

    hcm-sheet {
        --hcm-sheet-scroll-inset: 60px;

        /* Its lowest height fits the handle, title, a control row and the fixed Reset footer. */
        --hcm-sheet-peek-height: min(14.5rem, 50%);
    }

    .docked > .body,
    hcm-sheet {
        --hcm-sticky-inset: 60px;
    }

    /*
     * At its lowest height the sheet's list shows a strip shorter than a header and a row: no header sticks there (it
     * would cover the strip's only row), nothing fades and no scroll padding pushes a focused row past the strip; a row is
     * cut by the sheet's edge only (LESSONS 913).
     */
    hcm-sheet[detent='peek'] {
        --hcm-sheet-scroll-inset: 0px;
        --hcm-sticky-inset: 0px;
        --hcm-section-heading-position: static;
    }

    /*
     * Rows under the Layers panel's sticky section header (layer-panel-sections.ts): a row's part fades out and takes no
     * pointer as soon as its top reaches within 12 px of the header's foot (\`--hcm-sticky-inset\`: the header's 48 px plus
     * the 12 px a 24 px switch's 48 px ring reaches above it), instead of lying painted over under the header, where a finger
     * met the header and a switch or slider showed a target cut to a strip (the tour, docs/LESSONS.md 913). A scroll-driven
     * animation (\`view()\`): no script, nothing to keep in step; it stays focusable, and Tab scrolls it below the header
     * (the scrollers' 60 px scroll padding), where it shows again. Where no header sticks the inset is 0 and nothing fades
     * before it leaves the scroller.
     */
    .section-body > :not(hcm-overlay-list, hcm-photos-control, .labels, .switch-rows),
    .featured-row > *,
    .featured-list > li > *,
    .labels > :not(ul),
    .labels li > * {
        animation: hcm-under-header linear both;
        animation-timeline: view(block var(--hcm-sticky-inset, 0) 0);
        animation-range: exit 0% exit 1%;
    }

    @keyframes hcm-under-header {
        to {
            opacity: 0;
            pointer-events: none;
        }
    }

    .content {
        display: flex;
        flex-direction: column;
        gap: var(--hcm-space-medium);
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
        gap: var(--hcm-space-medium);
        padding: var(--hcm-space-small) var(--hcm-space-medium);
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

        /* Start beyond the sticky header's 12 px fade band so Compare accepts clicks as soon as the section opens. */
        margin-block: var(--hcm-space-medium, 12px) var(--hcm-space-small, 8px);
    }

    /* The size, weight and margins are baseStyles' h3 (title small); a list and a paragraph have no margin there. */
    .labels h3 {
        color: var(--md-sys-color-primary);
        line-height: var(--md-sys-typescale-title-small-line-height);
    }

    .labels li {
        display: flex;
        gap: var(--hcm-space-medium);
        align-items: center;
        justify-content: space-between;

        /* 48 px rows: each switch's 48 px touch target stays its own, none reaches over its neighbour (docs/LESSONS.md 618). */
        min-block-size: 48px;
    }

    .labels li > span {
        min-inline-size: 0;
        overflow-wrap: anywhere;
    }

    .labels p {
        color: var(--md-sys-color-on-surface-variant);
        font-size: var(--md-sys-typescale-body-small-size);
        line-height: var(--md-sys-typescale-body-small-line-height);
    }
`;
