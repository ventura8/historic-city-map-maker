import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { ifDefined } from 'lit/directives/if-defined.js';

import { defineHcmIcon } from './icon.js';
import { defineOnce, emit, logicalKey } from './internal.js';
import { baseStyles, cornerMorph, focusRing, stateLayer, touchTarget, typeStyles } from './styles.js';

export const HCM_SEGMENTED_BUTTON_TAG = 'hcm-segmented-button';

export interface SegmentOption {
    readonly value: string;
    /** Already localized. */
    readonly label: string;
    readonly icon?: string;
    /** The label's own language, when it is not the page's (a language list's names: WCAG 3.1.2). */
    readonly lang?: string;
}

const NEXT_KEYS: Readonly<Record<string, number>> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/**
 * What the segments draw, as one string: a parent that builds its options in `render` hands over a new array with the
 * same segments on every update, which must not undo the stacking (docs/LESSONS.md 295).
 */
function segmentsOf(options: readonly SegmentOption[] | undefined): string {
    return (options ?? []).map((option) => [option.value, option.label, option.icon ?? ''].join('\u0000')).join('\u0001');
}

/** A segment's icon: the check mark of the selected one, or its own, if any. */
function segmentIcon(name: string | undefined): TemplateResult | typeof nothing {
    return name === undefined || name === '' ? nothing : html`<hcm-icon name=${name}></hcm-icon>`;
}

/**
 * An M3 Expressive single-select connected button group, with radio-group semantics: one Tab stop on the selected segment, arrow keys
 * (wrapping), Home and End move and select, a click selects. Every selection fires `hcm-change` with `{value}`; the
 * selected segment shows a check mark. A press on the segment already selected fires `hcm-reselect` with `{value}` instead.
 * `manual`: the arrow keys only move the focus, and Space, Enter or a click selects, for a choice that acts at once (it asks a
 * server), where passing over a segment must do nothing. `disabled` keeps the focus: the segments say `aria-disabled` and answer
 * nothing, so a keyboard user is still there when the choice is free again. `label` names the group.
 * When the segments do not fit side by side even with
 * their labels wrapped (single words, a narrow dialog, WCAG 1.4.12's text spacing), the group stacks them one per row
 * (`stacked`, set on the next frame after a resize) until its host is again as wide as they need: a row that ran past a
 * dialog's edge made the dialog scroll sideways (the visual audit of 2026-10-17, 360 px).
 */
export class HcmSegmentedButton extends LitElement {
    static override readonly properties = {
        options: { attribute: false },
        value: { type: String },
        label: { type: String },
        disabled: { type: Boolean, reflect: true },
        manual: { type: Boolean },
        stacked: { type: Boolean, reflect: true },
        roving: { state: true },
    };

    static override readonly styles = [
        baseStyles,
        focusRing,
        stateLayer,
        touchTarget,
        typeStyles,
        css`
            /*
             * Each segment is as wide as its label (flex-basis auto: an equal-share basis of 0 wrapped the longest
             * Romanian label even on a wide screen) and never wider than its container: in a narrow one the segments
             * shrink to their longest word and a long label wraps inside a taller segment instead of scrolling the
             * page sideways (min-width: min-content keeps a label from spilling into its neighbour).
             */
            :host {
                display: inline-flex;
                max-inline-size: 100%;
            }

            .group {
                /* A pill's corner is half a segment's height, never 9999 px: beside one of those the browser drew the 8 px corners square. */
                --segment-pill: calc(var(--hcm-control-size, 40px) / 2);

                display: inline-flex;
                gap: 2px;
                max-inline-size: 100%;
            }

            button {
                display: inline-flex;
                flex: 1 1 auto;
                gap: 8px;
                align-items: center;
                justify-content: center;
                box-sizing: border-box;
                min-width: min-content;
                min-height: var(--hcm-control-size, 40px);
                padding-inline: var(--hcm-segment-padding, 12px);
                padding-block: 6px;
                text-align: center;
                margin: 0;
                border: 1px solid var(--md-sys-color-outline);
                border-radius: var(--md-sys-shape-corner-small);
                background: var(--md-sys-color-surface-container);
                color: var(--md-sys-color-on-surface);
                overflow: visible;

                ${cornerMorph}

                --hcm-icon-size: 18px;
            }

            /*
             * M3: a segment is at least 48 px wide (12 + 24 + 12), so the touch target never reaches past the group: a
             * two-letter label ("Nu") made a 46 px segment whose 48 px ring stuck out of a narrow container.
             */
            button > span {
                min-inline-size: calc(48px - 2 * var(--hcm-segment-padding, 12px));

                /* A panel's own overflow-wrap (anywhere) is inherited and cut "Hărți" into "Hăr / ți" instead of stacking. */
                overflow-wrap: normal;
                word-break: normal;
            }

            /* One segment per row: the host takes the whole line, so its width says when they fit side by side again. */
            :host([stacked]) {
                display: flex;
            }

            :host([stacked]) .group {
                --segment-pill: 24px;

                flex-direction: column;
                inline-size: 100%;
            }

            button:active,
            button[aria-checked='true'] {
                border-radius: var(--segment-pill);
            }

            /* Each stacked segment contains its entire touch target. */
            :host([stacked]) button {
                min-height: 48px;
            }

            /* M3 Expressive's connected group: the chosen segment filled in secondary; every one keeps its edge of 3:1. */
            button[aria-checked='true'] {
                background: var(--md-sys-color-secondary);
                color: var(--md-sys-color-on-secondary);
            }

            /* Dimmed by colour, not by opacity: the ring of a focused segment stays whole. */
            :host([disabled]) button {
                border-color: color-mix(in srgb, var(--md-sys-color-on-surface) 12%, transparent);
                background: none;
                color: color-mix(in srgb, var(--md-sys-color-on-surface) 38%, transparent);
                cursor: default;
            }

            :host([disabled]) button[aria-checked='true'] {
                background: color-mix(in srgb, var(--md-sys-color-on-surface) 12%, transparent);
            }

            :host([disabled]) button::before {
                opacity: 0;
            }

            :host(:not([stacked])) button:first-child {
                border-start-start-radius: var(--segment-pill);
                border-end-start-radius: var(--segment-pill);
            }

            :host(:not([stacked])) button:last-child {
                border-start-end-radius: var(--segment-pill);
                border-end-end-radius: var(--segment-pill);
            }

            :host([stacked]) button:first-child {
                border-start-start-radius: var(--md-sys-shape-corner-large);
                border-start-end-radius: var(--md-sys-shape-corner-large);
            }

            :host([stacked]) button:last-child {
                border-end-start-radius: var(--md-sys-shape-corner-large);
                border-end-end-radius: var(--md-sys-shape-corner-large);
            }

            :host([stacked]) button[aria-checked='true'] {
                border-radius: var(--segment-pill);
            }

            @media (forced-colors: active) {
                :host([disabled]) button {
                    color: GrayText;
                }

                button[aria-checked='true'] {
                    outline: 2px solid Highlight;
                    outline-offset: -3px;
                }
            }
        `,
    ];

    declare options: readonly SegmentOption[];
    declare value: string;
    declare label: string;
    /** No segment answers: what the choice changes is busy. */
    declare disabled: boolean;
    /** The arrow keys move the focus without selecting. */
    declare manual: boolean;
    declare stacked: boolean;
    /** `manual`: the segment the focus is on, the group's Tab stop until the focus leaves; else null. */
    declare private roving: string | null;

    /** The width the segments need side by side, measured when they last overflowed. */
    private needed = 0;
    private frame = 0;
    private readonly resizes = new ResizeObserver(() => {
        this.scheduleArrange();
    });

    constructor() {
        super();
        this.options = [];
        this.value = '';
        this.label = '';
        this.disabled = false;
        this.manual = false;
        this.stacked = false;
        this.roving = null;
    }

    override connectedCallback(): void {
        super.connectedCallback();
        this.resizes.observe(this);
    }

    override disconnectedCallback(): void {
        super.disconnectedCallback();
        this.resizes.disconnect();
        cancelAnimationFrame(this.frame);
        this.frame = 0;
    }

    protected override updated(changed: PropertyValues<this>): void {
        // The segments too: capped at its container, the host keeps its size while a wider text (WCAG 1.4.12's spacing)
        // makes them overflow it.
        for (const segment of Array.from(this.renderRoot.querySelectorAll('button'))) {
            this.resizes.observe(segment);
        }
        if (changed.has('options') && segmentsOf(changed.get('options')) !== segmentsOf(this.options)) {
            // New labels: measure them side by side again (the same labels in a new array keep the arrangement).
            this.stacked = false;
            this.scheduleArrange();
        }
    }

    /** Arranges the segments on the next frame: changing the layout inside the ResizeObserver's callback would resize what it observes. */
    private scheduleArrange(): void {
        if (this.frame === 0) {
            this.frame = requestAnimationFrame(() => {
                this.frame = 0;
                this.arrange();
            });
        }
    }

    /** Stacks the segments while they overflow the host, and puts them side by side once the host is wide enough. */
    private arrange(): void {
        if (!this.stacked && this.scrollWidth > this.clientWidth + 1) {
            this.needed = this.scrollWidth;
            this.stacked = true;
        } else if (this.stacked && this.clientWidth >= this.needed) {
            this.stacked = false;
        }
    }

    override render(): TemplateResult {
        const stop = this.roving ?? this.value;
        const tabStop = this.options.some((option) => option.value === stop) ? stop : this.options[0]?.value;
        return html`<div
            class="group"
            role="radiogroup"
            aria-label=${this.label}
            @keydown=${this.onKeyDown}
            @focusin=${this.onFocusIn}
            @focusout=${this.onFocusOut}
        >
            ${this.options.map((option) => this.renderOption(option, option.value === tabStop))}
        </div>`;
    }

    private renderOption(option: SegmentOption, tabStop: boolean): TemplateResult {
        const checked = option.value === this.value;
        return html`<button
            class="interactive touch-target label-large"
            role="radio"
            aria-checked=${String(checked)}
            tabindex=${tabStop ? '0' : '-1'}
            data-value=${option.value}
            aria-disabled=${this.disabled ? 'true' : nothing}
            lang=${ifDefined(option.lang)}
            @click=${() => {
                this.select(option.value);
            }}
        >
            ${segmentIcon(checked ? 'check' : option.icon)}<span>${option.label}</span>
        </button>`;
    }

    private select(value: string): void {
        if (this.disabled) {
            return;
        }
        if (value !== this.value) {
            this.value = value;
            emit(this, 'hcm-change', { value });
        } else {
            emit(this, 'hcm-reselect', { value });
        }
    }

    private readonly onKeyDown = (event: KeyboardEvent): void => {
        const from = this.roving ?? this.value;
        const index = this.options.findIndex((option) => option.value === from);
        const target = this.options[this.keyIndex(event.key, index)];
        if (target === undefined) {
            return;
        }
        event.preventDefault();
        if (this.manual) {
            this.roving = target.value;
        } else {
            this.select(target.value);
        }
        void this.updateComplete.then(() => {
            this.renderRoot.querySelector<HTMLElement>(`[tabindex='0']`)?.focus();
        });
    };

    /** `manual`: the focused segment, by a key or a click, is where the next arrow key starts. */
    private readonly onFocusIn = (event: FocusEvent): void => {
        if (this.manual) {
            this.roving = (event.target as HTMLElement).dataset['value'] ?? null;
        }
    };

    /** The focus left the group: its Tab stop is the selected segment again. */
    private readonly onFocusOut = (event: FocusEvent): void => {
        if (!(event.relatedTarget instanceof Node && this.renderRoot.contains(event.relatedTarget))) {
            this.roving = null;
        }
    };

    /** The option index a key moves to (wrapping), or -1 for a key the group does not handle. */
    private keyIndex(key: string, index: number): number {
        const count = this.options.length;
        const step = NEXT_KEYS[logicalKey(key, this)];
        if (step !== undefined) {
            return (Math.max(index, 0) + step + count) % count;
        }
        const ends: Readonly<Record<string, number>> = { Home: 0, End: count - 1 };
        return ends[key] ?? -1;
    }
}

export function defineHcmSegmentedButton(registry: CustomElementRegistry = customElements): void {
    defineHcmIcon(registry);
    defineOnce(registry, HCM_SEGMENTED_BUTTON_TAG, HcmSegmentedButton);
}

declare global {
    interface HTMLElementTagNameMap {
        'hcm-segmented-button': HcmSegmentedButton;
    }
}
