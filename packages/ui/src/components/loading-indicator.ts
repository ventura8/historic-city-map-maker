import { LitElement, css, html, type TemplateResult } from 'lit';

import { defineOnce } from './internal.js';
import { LOADING_SHAPES } from './loading-shapes.js';
import { baseStyles } from './styles.js';

export const HCM_LOADING_INDICATOR_TAG = 'hcm-loading-indicator';

/**
 * The M3 Expressive loading indicator: a 38 px shape that morphs and turns inside a 48 px box, for waits shorter than
 * a few seconds (the viewer's boot). Seven rounded SVG outlines morph as the indicator turns; under reduced motion it only pulses.
 * `contained` puts it on a primary-container disc (over the map).
 * `role="progressbar"` without a value, named by `label`.
 */
export class HcmLoadingIndicator extends LitElement {
    static override readonly properties = {
        label: { type: String },
        contained: { type: Boolean, reflect: true },
    };

    static override readonly styles = [
        baseStyles,
        css`
            :host {
                display: inline-grid;
                place-items: center;
                width: 48px;
                height: 48px;
                border-radius: var(--md-sys-shape-corner-full);
            }

            :host([contained]) {
                background: var(--md-sys-color-primary-container);
            }

            .shape {
                width: 38px;
                height: 38px;
                fill: var(--md-sys-color-primary);
                animation: turn 4.2s linear infinite;
            }

            :host([contained]) .shape {
                width: 32px;
                height: 32px;
                fill: var(--md-sys-color-on-primary-container);
            }

            circle {
                display: none;
            }

            @keyframes turn {
                to {
                    transform: rotate(1turn);
                }
            }

            @keyframes pulse {
                50% {
                    opacity: 0.4;
                }
            }

            @media (prefers-reduced-motion: reduce) {
                .shape {
                    animation: pulse 2s linear infinite;
                }

                path {
                    display: none;
                }

                circle {
                    display: inline;
                }
            }

            @media (forced-colors: active) {
                :host .shape,
                :host([contained]) .shape {
                    fill: Highlight;
                }
            }
        `,
    ];

    declare label: string;
    declare contained: boolean;

    constructor() {
        super();
        this.label = '';
        this.contained = false;
    }

    override render(): TemplateResult {
        return html`<svg class="shape" part="indicator" viewBox="0 0 40 40" role="progressbar" aria-label=${this.label}>
            <path d=${LOADING_SHAPES[0]}>
                <animate attributeName="d" values=${LOADING_SHAPES.join(';')} dur="4.2s" repeatCount="indefinite"></animate>
            </path>
            <circle cx="20" cy="20" r="20"></circle>
        </svg>`;
    }
}

export function defineHcmLoadingIndicator(registry: CustomElementRegistry = customElements): void {
    defineOnce(registry, HCM_LOADING_INDICATOR_TAG, HcmLoadingIndicator);
}

declare global {
    interface HTMLElementTagNameMap {
        'hcm-loading-indicator': HcmLoadingIndicator;
    }
}
