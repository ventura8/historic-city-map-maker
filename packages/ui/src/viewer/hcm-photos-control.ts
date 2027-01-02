/**
 * `<hcm-photos-control>`: the Photos switch of the Layers panel, directly under the Map labels' POIs switch and in its
 * style (the owner, 2026-11-15, design B). The switch shows or hides every photo marker (`hcm-overlay-visibility` with
 * `{id: 'photos', visible}`, the same event as the list's row, so the hash keeps it). A chevron beside it (a 48 px target),
 * a long press or a right-click on the row, or ArrowDown / Alt+ArrowDown on the switch opens a small popover: a radio
 * group "All" / "Selected year" and one of ±5, ±10 (the default) or ±25 years. Each choice fires
 * `hcm-photos-near` with `{near}` (null: every photo). Esc closes the popover and gives the focus back to the chevron. While
 * near-year is on, a calendar badge sits on the row.
 */
import { PHOTO_YEAR_WINDOW, PHOTOS_NEAR_WINDOWS, PHOTOS_OVERLAY_ID, translate, DEFAULT_LOCALE, type ViewerLocale } from '@hcm/shared';
import { LitElement, css, html, nothing, type TemplateResult } from 'lit';

import { radioStyles } from '../components/radio-styles.js';
import { EMPTY } from './empty.js';
import { visuallyHidden } from '../components/styles.js';
import { baseStyles } from './shared-styles.js';

export const HCM_PHOTOS_CONTROL_TAG = 'hcm-photos-control';

/** How long a finger rests on the row before the popover opens. */
export const LONG_PRESS_MS = 500;

/** `hcm-photos-near`: the visitor's scope; null shows every photo. */
interface PhotosNearDetail {
    readonly near: number | null;
}

export class HcmPhotosControl extends LitElement {
    static override readonly properties = {
        visible: { type: Boolean },
        near: { attribute: false },
        opacity: { type: Number },
        locale: { type: String },
        open: { type: Boolean, reflect: true },
        said: { state: true },
    };

    static override readonly styles = [
        baseStyles,
        radioStyles,
        visuallyHidden,
        css`
            :host {
                display: block;
                padding-block: var(--hcm-space-small);
            }

            .row {
                display: flex;
                gap: var(--hcm-space-small);
                align-items: center;

                /* The row is at least 48 px: the switch's and the chevron's targets stay their own (docs/LESSONS.md 618). */
                min-block-size: 48px;
                padding-inline: 16px;
                border-radius: var(--md-sys-shape-corner-large);
                background: var(--md-sys-color-surface-container-high);
                -webkit-touch-callout: none;
                user-select: none;
            }

            /*
             * Under the Layers panel's sticky heading each line goes on its own, as the panel's rows do
             * (layer-panel-styles.ts): as one block, taller than the sheet's list when open, the control kept its first
             * line half under the heading.
             */
            .row > *,
            .popover > * {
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

            .name {
                flex: 1;
                min-inline-size: 0;
                overflow-wrap: anywhere;
            }

            .badge {
                display: inline-flex;
                color: var(--md-sys-color-primary);
            }

            .chevron {
                display: inline-grid;
                place-items: center;
                flex: none;
                inline-size: 48px;
                block-size: 48px;
                padding: 0;
                border: 0;
                border-radius: var(--md-sys-shape-corner-full);
                background: none;
                color: var(--md-sys-color-on-surface-variant);
                font: inherit;
            }

            .chevron:focus-visible {
                outline: 3px solid var(--md-sys-color-secondary);
                outline-offset: 2px;
            }

            .popover {
                display: flex;
                flex-direction: column;
                gap: var(--hcm-space-small);
                margin-block-start: var(--hcm-space-small);
                padding: var(--hcm-space-medium) var(--hcm-space-large);
                border-radius: var(--md-sys-shape-corner-medium);
                background: var(--md-sys-color-surface-container-high);
                color: var(--md-sys-color-on-surface);
                box-shadow: var(--md-sys-elevation-level2);
            }

            [role='radiogroup'] {
                display: flex;
                flex-wrap: wrap;
                gap: 0 16px;
            }

            .popover label {
                display: inline-flex;
                align-items: center;
                gap: 8px;
                min-block-size: 48px;
            }

            .popover p {
                margin-block-start: calc(var(--hcm-space-medium) - var(--hcm-space-small));
                color: var(--md-sys-color-on-surface-variant);
                font-size: var(--md-sys-typescale-label-medium-size);
            }
        `,
    ];

    declare visible: boolean;
    declare near: number | null;
    /** The photo markers' opacity, 0 to 1 (the slider in the popover, the overlay list's row before 2026-11-16). */
    declare opacity: number;
    declare locale: ViewerLocale;
    declare open: boolean;
    /** The polite live region's text: the photos' new opacity once a change settles. */
    declare said: string;

    #press: ReturnType<typeof setTimeout> | null = null;

    constructor() {
        super();
        this.visible = true;
        this.near = null;
        this.opacity = 1;
        this.locale = DEFAULT_LOCALE;
        this.open = false;
        this.said = '';
    }

    override disconnectedCallback(): void {
        super.disconnectedCallback();
        this.#endPress();
    }

    override render(): TemplateResult {
        const name = translate(this.locale, 'layers.photos');
        return html`<div
                class="row"
                @contextmenu=${this.#onContextMenu}
                @pointerdown=${this.#startPress}
                @pointerup=${this.#endPress}
                @pointercancel=${this.#endPress}
                @pointerleave=${this.#endPress}
            >
                <span class="name">${name}</span>${this.#badge()}
                <button
                    class="chevron"
                    type="button"
                    aria-haspopup="true"
                    aria-expanded=${this.open ? 'true' : 'false'}
                    aria-controls="photos-scope"
                    aria-label=${translate(this.locale, 'photosScope.options')}
                    title=${translate(this.locale, 'photosScope.options')}
                    @click=${this.#toggleOpen}
                >
                    <hcm-icon name=${this.open ? 'expand_less' : 'expand_more'}></hcm-icon>
                </button>
                <hcm-switch
                    compact
                    .checked=${this.visible}
                    .label=${name}
                    @hcm-change=${this.#onSwitch}
                    @keydown=${this.#onSwitchKey}
                ></hcm-switch>
            </div>
            ${this.open ? this.#popover() : nothing}
            <div class="visually-hidden" role="status" aria-live="polite">${this.said}</div>`;
    }

    #badge(): TemplateResult {
        if (this.near === null) {
            return EMPTY;
        }
        const label = translate(this.locale, 'photosScope.nearOn', { years: String(this.near) });
        return html`<span class="badge" role="img" aria-label=${label} title=${label}><hcm-icon name="event"></hcm-icon></span>`;
    }

    #choice(group: string, label: string, checked: boolean, near: number | null): TemplateResult {
        return html`<label>
            <input
                class="touch-target"
                type="radio"
                name=${group}
                .checked=${checked}
                @click=${() => {
                    this.#setNear(near);
                }}
            />
            ${label}
        </label>`;
    }

    #popover(): TemplateResult {
        const window = this.near ?? PHOTO_YEAR_WINDOW;
        return html`<div id="photos-scope" class="popover" @keydown=${this.#onPopoverKey}>
            <div role="radiogroup" aria-label=${translate(this.locale, 'photosScope.options')}>
                ${this.#choice('scope', translate(this.locale, 'photosScope.all'), this.near === null, null)}
                ${this.#choice('scope', translate(this.locale, 'photosScope.near'), this.near !== null, window)}
            </div>
            <p id="photos-window">${translate(this.locale, 'photosScope.window')}</p>
            <div role="radiogroup" aria-labelledby="photos-window">
                ${PHOTOS_NEAR_WINDOWS.map((years) =>
                    this.#choice('window', translate(this.locale, 'photosScope.years', { years: String(years) }), years === window, years),
                )}
            </div>
            ${this.#opacitySlider()}
        </div>`;
    }

    /** The photo markers' opacity: `hcm-overlay-opacity` for `photos`, as the overlay list's row sent it (the hash keeps it). */
    #opacitySlider(): TemplateResult {
        const percent = Math.round(this.opacity * 100);
        const label = translate(this.locale, 'layers.opacity', { name: translate(this.locale, 'layers.photos') });
        const send = (event: Event, final: boolean): void => {
            event.stopPropagation();
            const opacity = (event as CustomEvent<{ readonly value: number }>).detail.value / 100;
            const detail = { id: PHOTOS_OVERLAY_ID, opacity, final };
            if (final) {
                const name = translate(this.locale, 'layers.photos');
                this.said = translate(this.locale, 'layers.opacityChanged', { name, percent: String(Math.round(opacity * 100)) });
            }
            this.dispatchEvent(new CustomEvent('hcm-overlay-opacity', { bubbles: true, composed: true, detail }));
        };
        return html`<p>${label}</p>
            <hcm-slider
                class="opacity"
                min="0"
                max="100"
                step="1"
                .value=${percent}
                label=${label}
                value-text=${translate(this.locale, 'layers.opacityValue', { percent: String(percent) })}
                @hcm-input=${(event: Event) => {
                    send(event, false);
                }}
                @hcm-change=${(event: Event) => {
                    send(event, true);
                }}
            ></hcm-slider>`;
    }

    #setNear(near: number | null): void {
        const detail: PhotosNearDetail = { near };
        this.dispatchEvent(new CustomEvent('hcm-photos-near', { bubbles: true, composed: true, detail }));
    }

    readonly #onSwitch = (event: CustomEvent<{ readonly checked: boolean }>): void => {
        event.stopPropagation();
        const detail = { id: PHOTOS_OVERLAY_ID, visible: event.detail.checked };
        this.dispatchEvent(new CustomEvent('hcm-overlay-visibility', { bubbles: true, composed: true, detail }));
    };

    readonly #onSwitchKey = (event: KeyboardEvent): void => {
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            this.#show();
        }
    };

    readonly #onPopoverKey = (event: KeyboardEvent): void => {
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            this.open = false;
            void this.updateComplete.then(() => {
                this.renderRoot.querySelector<HTMLButtonElement>('.chevron')?.focus();
            });
        }
    };

    readonly #toggleOpen = (): void => {
        if (this.open) {
            this.open = false;
            return;
        }
        this.#show();
    };

    readonly #onContextMenu = (event: Event): void => {
        event.preventDefault();
        this.#show();
    };

    readonly #startPress = (event: PointerEvent): void => {
        if (event.pointerType !== 'touch') {
            return;
        }
        this.#endPress();
        this.#press = setTimeout(() => {
            this.#press = null;
            this.#show();
        }, LONG_PRESS_MS);
    };

    readonly #endPress = (): void => {
        if (this.#press !== null) {
            clearTimeout(this.#press);
            this.#press = null;
        }
    };

    /** Opens the popover and puts the focus on its checked choice. */
    #show(): void {
        this.open = true;
        void this.updateComplete.then(() => {
            this.renderRoot.querySelector<HTMLInputElement>('input[name=scope]:checked')?.focus();
        });
    }
}

/** Registers `<hcm-photos-control>` once; calling it again is a no-op. */
export function defineHcmPhotosControl(registry: CustomElementRegistry = customElements): void {
    if (registry.get(HCM_PHOTOS_CONTROL_TAG) === undefined) {
        registry.define(HCM_PHOTOS_CONTROL_TAG, HcmPhotosControl);
    }
}

declare global {
    interface HTMLElementTagNameMap {
        'hcm-photos-control': HcmPhotosControl;
    }
}
