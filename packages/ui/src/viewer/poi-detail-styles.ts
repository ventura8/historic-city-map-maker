/** Styles of `<hcm-poi-detail>`: the category, the facts, the plans and the pictures of a place (M3 Expressive shapes and type). */
import { css } from 'lit';

export const poiDetailStyles = css`
    :host {
        display: block;
    }

    .category {
        display: flex;
        align-items: center;
        gap: 12px;
        font-size: var(--md-sys-typescale-label-large-size);
        line-height: var(--md-sys-typescale-label-large-line-height);
        font-weight: var(--md-sys-typescale-label-large-weight);
    }

    .facts dl {
        display: grid;
        grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
        gap: 8px 16px;
        margin: 0;
        padding: 16px;
        border-radius: var(--md-sys-shape-corner-large);
        background: var(--md-sys-color-surface-container-high);
    }

    .facts dt {
        grid-column: 1;
        color: var(--md-sys-color-on-surface-variant);
        font-size: var(--md-sys-typescale-body-medium-size);
    }

    .facts dd {
        grid-column: 2;
        margin: 0;
    }

    .facts .related {
        min-block-size: 48px;
        padding: 0;
        border: 0;
        background: none;
        color: var(--md-sys-color-primary);
        font: inherit;
        text-align: start;
        cursor: pointer;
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
        flex: none;
        inline-size: 40px;
        block-size: 40px;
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
        border-radius: var(--md-sys-shape-corner-large);
        overflow: hidden;
        background: var(--md-sys-color-surface-container-highest);
        cursor: pointer;
    }

    .picture {
        display: block;
        inline-size: 100%;
        max-block-size: 240px;
        object-fit: cover;
        border-radius: var(--md-sys-shape-corner-large);
    }

    .kinds {
        margin: 0 0 8px;
    }

    .maps button {
        display: flex;
        align-items: center;
        gap: 12px;
        inline-size: 100%;
        min-block-size: 56px;
        padding-inline: 16px;
        border: 1px solid transparent;
        border-radius: var(--md-sys-shape-corner-large);
        background: var(--md-sys-color-surface-container-high);
        color: var(--md-sys-color-on-surface);
        font: inherit;
        text-align: start;
        cursor: pointer;
    }

    /* A plan on the map is the chosen one of the list: the selected pair of colours and a full corner. */
    .maps button[aria-pressed='true'] {
        border-radius: var(--md-sys-shape-corner-full);
        background: var(--md-sys-color-secondary);
        color: var(--md-sys-color-on-secondary);
    }

    .maps button,
    .thumbs button {
        transition: border-radius var(--md-sys-motion-spring-fast-spatial-duration) var(--md-sys-motion-spring-fast-spatial-easing);
    }

    .thumbs button:active {
        border-radius: var(--md-sys-shape-corner-small);
    }

    @media (prefers-reduced-motion: reduce) {
        .maps button,
        .thumbs button {
            transition: none;
        }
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
`;
