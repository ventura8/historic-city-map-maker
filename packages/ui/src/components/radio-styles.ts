import { css } from 'lit';

/** M3 radios keep the browser's grouping, keyboard navigation and form behaviour. */
export const radioStyles = css`
    /* Drawn radios: a 2 px ring with 3:1 against the surface, the dot in primary when chosen (the label is the target). */
    input[type='radio'] {
        position: relative;
        display: grid;
        place-content: center;
        box-sizing: border-box;
        inline-size: 20px;
        block-size: 20px;
        flex: none;
        margin: 0;
        background: transparent;
        border: 2px solid var(--md-sys-color-on-surface-variant, CanvasText);
        border-radius: var(--md-sys-shape-corner-full, 50%);
        appearance: none;
        cursor: pointer;
    }

    /* The whole 48 px square around the radio takes the pointer (M3 touch target), as the label does. */
    input[type='radio']::after {
        position: absolute;
        inset: 50% auto auto 50%;
        inline-size: 48px;
        block-size: 48px;
        content: '';
        transform: translate(-50%, -50%);
    }

    input[type='radio']:checked {
        border-color: var(--md-sys-color-primary, Highlight);
    }

    input[type='radio']:checked::before {
        inline-size: 10px;
        block-size: 10px;
        border-radius: var(--md-sys-shape-corner-full, 50%);
        background: var(--md-sys-color-primary, Highlight);
        content: '';
    }

    input[type='radio']:focus-visible {
        outline: var(--md-sys-state-focus-indicator-thickness, 3px) solid var(--md-sys-color-secondary, Highlight);
        outline-offset: 2px;
    }

    input[type='radio']:disabled {
        border-color: color-mix(in srgb, var(--md-sys-color-on-surface, CanvasText) 38%, transparent);
        cursor: default;
    }

    @media (forced-colors: active) {
        input[type='radio']:checked {
            border-color: Highlight;
        }

        input[type='radio']:checked::before {
            background: Highlight;
            forced-color-adjust: none;
        }
    }
`;
