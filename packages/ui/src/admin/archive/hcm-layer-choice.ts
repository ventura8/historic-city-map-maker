/**
 * `<hcm-layer-choice>`: Replace existing layer in an archive's report (`docs/research/M20-import-local.md` §8.9), a select-only
 * combobox whose list is drawn in the page (2026-12-05). A native `<select>` draws its open list outside the page: a person driving
 * the admin through screenshots (the owner's browser agents) never saw it open, and keys pressed while it was open went into that
 * hidden list, so the field was set with scripts. Here a click or Enter, Space, the arrows, Home or End open the list in the page;
 * the arrows and a typed letter move through it, Enter, Space or a click choose, Escape or leaving close it. A choice fires
 * `hcm-change` with `{value}`. The button and every option are at least 48 px tall.
 */
import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { ifDefined } from 'lit/directives/if-defined.js';

import { emit } from '../../components/internal.js';
import { baseStyles, focusRing } from '../../components/styles.js';

export const HCM_LAYER_CHOICE_TAG = 'hcm-layer-choice';

export interface LayerOption {
    readonly value: string;
    readonly label: string;
}

type Move = (active: number, last: number) => number;

const MOVES: Readonly<Record<string, Move>> = {
    ArrowDown: (active, last) => Math.min(last, active + 1),
    ArrowUp: (active) => Math.max(0, active - 1),
    Home: () => 0,
    End: (_active, last) => last,
};

/** The next option after `from` whose label starts with `letter` (a typed letter jumps there), or `from` when none does. */
export function typedTo(options: readonly LayerOption[], from: number, letter: string): number {
    const wanted = letter.toLocaleLowerCase();
    const order = [...options.keys()].map((step) => (from + 1 + step) % options.length);
    return order.find((index) => options[index]?.label.toLocaleLowerCase().startsWith(wanted) === true) ?? from;
}

export class HcmLayerChoice extends LitElement {
    static override readonly properties = {
        options: { attribute: false },
        value: { type: String },
        label: { type: String },
        help: { type: String },
        disabled: { type: Boolean, reflect: true },
        open: { state: true },
        active: { state: true },
    };

    static override readonly styles = [
        baseStyles,
        focusRing,
        css`
            :host {
                display: flex;
                flex-direction: column;
                gap: 4px;
            }

            #label {
                font-size: var(--md-sys-typescale-body-medium-size, 0.875rem);
            }

            button {
                display: flex;
                gap: 12px;
                align-items: center;
                justify-content: space-between;
                box-sizing: border-box;
                min-block-size: 56px;
                padding-inline: 16px;
                border: 1px solid var(--md-sys-color-outline, CanvasText);
                border-radius: var(--md-sys-shape-corner-medium, 12px);
                background: transparent;
                color: inherit;
                font: inherit;
                text-align: start;
                cursor: pointer;
            }

            button:disabled {
                cursor: default;
                opacity: 0.38;
            }

            .arrow {
                flex: none;
                border-inline: 6px solid transparent;
                border-block-start: 6px solid currentcolor;
            }

            ul {
                max-block-size: 20rem;
                margin: 0;
                padding: 0;
                overflow-y: auto;
                border-radius: var(--md-sys-shape-corner-large, 16px);
                background: var(--md-sys-color-surface-container, Canvas);
                list-style: none;
            }

            li {
                position: relative;
                display: flex;
                align-items: center;
                box-sizing: border-box;
                min-block-size: 48px;
                padding-inline: 16px;
                cursor: pointer;
            }

            li[aria-selected='true'] {
                background: var(--md-sys-color-secondary-container, Highlight);
                color: var(--md-sys-color-on-secondary-container, HighlightText);
            }

            .note {
                color: var(--md-sys-color-on-surface-variant, CanvasText);
                font-size: var(--md-sys-typescale-body-small-size, 0.75rem);
            }

            /* The option the keys are on, or the pointer's: the kit's state layer over the option's own fill. */
            li[data-active]::before,
            li:hover::before {
                position: absolute;
                inset: 0;
                background: currentcolor;
                content: '';
                opacity: var(--md-sys-state-focus-state-layer-opacity, 0.1);
                pointer-events: none;
            }

            button:focus-visible {
                outline-offset: 0;
            }
        `,
    ];

    declare options: readonly LayerOption[];
    declare value: string;
    declare label: string;
    declare help: string;
    declare disabled: boolean;
    declare open: boolean;
    /** The option the keys are on while the list is open. */
    declare active: number;

    constructor() {
        super();
        this.options = [];
        this.value = '';
        this.label = '';
        this.help = '';
        this.disabled = false;
        this.open = false;
        this.active = 0;
    }

    override render(): TemplateResult {
        const shown = this.options[this.#index()]?.label ?? '';
        return html`<span id="label">${this.label}</span>
            <div @focusout=${this.#leave}>
                <button
                    id="button"
                    type="button"
                    role="combobox"
                    aria-haspopup="listbox"
                    aria-expanded=${String(this.open)}
                    aria-controls="list"
                    aria-labelledby="label"
                    aria-describedby="help"
                    aria-activedescendant=${ifDefined(this.open ? `option-${String(this.active)}` : undefined)}
                    ?disabled=${this.disabled}
                    @click=${this.#toggle}
                    @keydown=${this.#key}
                >
                    <span>${shown}</span><span class="arrow" aria-hidden="true"></span>
                </button>
                ${this.open ? this.#list() : nothing}
            </div>
            <span class="note" id="help">${this.help}</span>`;
    }

    protected override updated(changed: PropertyValues): void {
        if (this.open && (changed.has('active') || changed.has('open'))) {
            this.renderRoot.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest' });
        }
    }

    #list(): TemplateResult {
        const chosen = this.#index();
        return html`<ul id="list" role="listbox" aria-labelledby="label">
            ${this.options.map(
                (option, index) =>
                    html`<li
                        id=${`option-${String(index)}`}
                        role="option"
                        tabindex="-1"
                        data-value=${option.value}
                        aria-selected=${String(index === chosen)}
                        ?data-active=${index === this.active}
                        @click=${() => {
                            this.#choose(index);
                        }}
                    >
                        ${option.label}
                    </li>`,
            )}
        </ul>`;
    }

    #index(): number {
        return Math.max(
            0,
            this.options.findIndex((option) => option.value === this.value),
        );
    }

    readonly #toggle = (): void => {
        this.active = this.#index();
        this.open = !this.open;
    };

    readonly #key = (event: KeyboardEvent): void => {
        const move = MOVES[event.key];
        if (move !== undefined) {
            event.preventDefault();
            this.active = this.open ? move(this.active, this.options.length - 1) : this.#index();
            this.open = true;
            return;
        }
        if (this.open) {
            this.#openKey(event);
        }
    };

    /** A key while the list is open: Escape closes it, Enter or Space choose, a letter jumps. */
    #openKey(event: KeyboardEvent): void {
        if (event.key === 'Escape') {
            event.preventDefault();
            this.open = false;
        } else if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            this.#choose(this.active);
        } else if (event.key.length === 1) {
            this.active = typedTo(this.options, this.active, event.key);
        }
    }

    #choose(index: number): void {
        const option = this.options[index];
        this.open = false;
        this.renderRoot.querySelector<HTMLButtonElement>('#button')?.focus();
        if (option !== undefined && option.value !== this.value) {
            this.value = option.value;
            emit(this, 'hcm-change', { value: option.value });
        }
    }

    readonly #leave = (event: FocusEvent): void => {
        const next = event.relatedTarget;
        if (!(next instanceof Node && this.renderRoot.contains(next))) {
            this.open = false;
        }
    };
}

declare global {
    interface HTMLElementTagNameMap {
        'hcm-layer-choice': HcmLayerChoice;
    }
}
