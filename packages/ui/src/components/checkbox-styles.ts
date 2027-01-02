import { css } from 'lit';

/**
 * M3's check box drawn on the browser's own: an 18 px box with a 2 px border (3:1 against the surface, which a native drawing does
 * not reach), the tick inside, and a 48 px target around it. Its keyboard, its label and its form behaviour stay the browser's.
 */
export const checkboxStyles = css`
    input[type='checkbox'] {
        --hcm-layer-color: var(--md-sys-color-on-surface, CanvasText);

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

    /* M3's state layer: a 40 px disc of the content colour inside the 48 px target, which keeps its square corners for the pointer. */
    input[type='checkbox']:enabled:hover::after {
        --hcm-layer-opacity: var(--md-sys-state-hover-state-layer-opacity, 0.08);
    }

    input[type='checkbox']:enabled:active::after {
        --hcm-layer-opacity: var(--md-sys-state-pressed-state-layer-opacity, 0.1);
    }

    input[type='checkbox']:enabled:is(:hover, :active)::after {
        --hcm-layer: color-mix(in srgb, var(--hcm-layer-color) calc(var(--hcm-layer-opacity) * 100%), transparent);

        background: radial-gradient(circle, var(--hcm-layer) 19.5px, transparent 20px);
    }

    input[type='checkbox']:checked {
        --hcm-layer-color: var(--md-sys-color-primary, Highlight);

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

    input[type='checkbox']:focus-visible {
        outline: var(--md-sys-state-focus-indicator-thickness, 3px) solid var(--md-sys-color-secondary, Highlight);
        outline-offset: 2px;
    }

    input[type='checkbox']:disabled {
        border-color: color-mix(in srgb, var(--md-sys-color-on-surface, CanvasText) 38%, transparent);
        cursor: default;
    }

    input[type='checkbox']:checked:disabled {
        border-color: transparent;
        background: color-mix(in srgb, var(--md-sys-color-on-surface, CanvasText) 38%, transparent);
    }

    input[type='checkbox']:checked:disabled::before {
        background: var(--md-sys-color-surface, Canvas);
    }

    @media (forced-colors: active) {
        input[type='checkbox']:checked {
            border-color: Highlight;
        }

        input[type='checkbox']:checked::before {
            background: Highlight;
            forced-color-adjust: none;
        }

        input[type='checkbox']:disabled {
            border-color: GrayText;
        }

        input[type='checkbox']:checked:disabled::before {
            background: GrayText;
        }
    }
`;
