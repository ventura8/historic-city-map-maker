import { css } from 'lit';

import { buttonBox, focusRing, stateLayer, touchTarget } from './styles.js';

/**
 * `hcm-button`'s look for what has to stay a native element in the page's own tree: a link that is a button to the eye, and a
 * form's submit button (Enter in a field presses it, which a button inside a shadow root does not get). The markup is
 * `class="button interactive touch-target"`, filled, or with `tonal` or `text`. The kit's focus
 * ring comes with it: five pages that had to bring their own forgot it, and the browser's ring had 2.16:1 (lesson 988).
 */
export const buttonStyles = [
    focusRing,
    stateLayer,
    touchTarget,
    css`
        .button {
            ${buttonBox}

            font-family: var(--md-sys-typescale-label-large-font);
            font-size: var(--md-sys-typescale-label-large-size);
            font-weight: var(--md-sys-typescale-label-large-weight);
            line-height: var(--md-sys-typescale-label-large-line-height);
            letter-spacing: var(--md-sys-typescale-label-large-tracking);
            text-align: center;
            text-decoration: none;
        }

        .button:active {
            border-radius: var(--md-sys-shape-corner-small);
        }

        .button.tonal {
            background: var(--md-sys-color-secondary-container);
            color: var(--md-sys-color-on-secondary-container);
        }

        .button:disabled {
            background: color-mix(in srgb, var(--md-sys-color-on-surface) 12%, transparent);
            color: color-mix(in srgb, var(--md-sys-color-on-surface) 38%, transparent);
        }

        .button.text {
            padding-inline: 12px;
            background: none;
        }

        .button.text:enabled,
        a.button.text {
            color: var(--md-sys-color-primary);
        }

        @media (forced-colors: active) {
            .button {
                border: 1px solid ButtonText;
            }
        }
    `,
];
