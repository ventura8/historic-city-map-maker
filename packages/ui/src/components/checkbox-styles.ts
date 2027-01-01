import { css } from 'lit';

/**
 * M3's check box drawn on the browser's own: an 18 px box with a 2 px border (3:1 against the surface, which a native drawing does
 * not reach), the tick inside, and a 48 px target around it. Its keyboard, its label and its form behaviour stay the browser's.
 */
export const checkboxStyles = css`
    input[type='checkbox'] {
        position: relative;
        display: grid;
        flex: none;
        place-content: center;
        box-sizing: border-box;
        inline-size: 18px;
        block-size: 18px;
        margin: 0;
        border: 2px solid var(--md-sys-color-on-surface-variant, CanvasText);
        border-radius: calc(var(--md-sys-shape-corner-extra-small) / 2);
        appearance: none;
        cursor: pointer;
    }

    input[type='checkbox']::after {
        position: absolute;
        inset: 50% auto auto 50%;
        inline-size: 48px;
        block-size: 48px;
        content: '';
        transform: translate(-50%, -50%);
    }

    input[type='checkbox']:checked {
        border-color: var(--md-sys-color-primary, Highlight);
        background: var(--md-sys-color-primary, Highlight);
    }

    input[type='checkbox']:checked::before {
        inline-size: 12px;
        block-size: 12px;
        background: var(--md-sys-color-on-primary, Canvas);
        clip-path: polygon(14% 44%, 0 65%, 50% 100%, 100% 16%, 80% 0, 43% 62%);
        content: '';
    }

    input[type='checkbox']:disabled {
        border-color: color-mix(in srgb, var(--md-sys-color-on-surface, CanvasText) 38%, transparent);
        cursor: default;
    }

    input[type='checkbox']:focus-visible {
        outline: var(--md-sys-state-focus-indicator-thickness, 3px) solid var(--md-sys-color-secondary, Highlight);
        outline-offset: 2px;
    }

    @media (forced-colors: active) {
        input[type='checkbox']:checked {
            border-color: Highlight;
        }

        input[type='checkbox']:checked::before {
            background: Highlight;
            forced-color-adjust: none;
        }
    }
`;
