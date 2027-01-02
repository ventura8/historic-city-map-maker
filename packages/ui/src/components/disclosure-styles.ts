import { css } from 'lit';

/**
 * Every native `<details>` of the admin opens from the same row: 48 px high, a state layer, and a chevron at its end that turns
 * with the fast spatial spring (at once under reduced motion). The chevron is drawn by CSS with an empty text alternative, so the
 * row's name stays its own words; the browser says open or closed. The layer reaches 12 px past the words on both sides: a box
 * with its own padding sets `--hcm-summary-inset` to that padding instead, and the row fills it from edge to edge.
 */
export const disclosureStyles = css`
    summary {
        --inset: var(--hcm-summary-inset, 12px);

        display: flex;
        gap: 12px;
        align-items: center;
        justify-content: space-between;
        box-sizing: border-box;
        min-block-size: 48px;
        margin-inline: calc(-1 * var(--inset));
        padding-inline: var(--inset);
        border-radius: var(--md-sys-shape-corner-medium);
        font-size: var(--md-sys-typescale-title-small-size);
        font-weight: var(--md-sys-typescale-title-small-weight);
        line-height: var(--md-sys-typescale-title-small-line-height);
        cursor: pointer;
        list-style: none;
        transition: background-color var(--md-sys-motion-spring-fast-effects-duration) var(--md-sys-motion-spring-fast-effects-easing);
    }

    summary::-webkit-details-marker {
        display: none;
    }

    summary::after {
        flex: none;
        inline-size: 24px;
        block-size: 24px;
        overflow: hidden;
        content: 'expand_more' / '';
        font:
            400 24px / 1 'HCM Material Symbols Rounded',
            sans-serif;
        font-feature-settings: 'liga';
        letter-spacing: normal;
        white-space: nowrap;
        direction: ltr;
        transition: rotate var(--md-sys-motion-spring-fast-spatial-duration) var(--md-sys-motion-spring-fast-spatial-easing);
    }

    details[open] > summary::after {
        rotate: 180deg;
    }

    summary:hover {
        background: color-mix(in srgb, currentcolor calc(var(--md-sys-state-hover-state-layer-opacity) * 100%), transparent);
    }

    summary:focus-visible {
        outline-offset: calc(-1 * var(--md-sys-state-focus-indicator-thickness, 3px));
    }

    summary:active {
        background: color-mix(in srgb, currentcolor calc(var(--md-sys-state-pressed-state-layer-opacity) * 100%), transparent);
    }
`;
