/** Secondary editor actions in an anchored Material menu. */
import { LitElement, css, html, type TemplateResult } from 'lit';

import { defineHcmIcon } from '../../components/icon.js';
import { defineOnce, emit } from '../../components/internal.js';
import { defineHcmMenu } from '../../components/menu.js';
import { stateLayer, touchTarget } from '../../components/styles.js';
import { adminBase } from '../shell/admin-styles.js';

export const HCM_OVERFLOW_MENU_TAG = 'hcm-overflow-menu';

export interface OverflowAction {
    readonly id: string;
    /** Already in the admin's language: the button's text. */
    readonly label: string;
    readonly icon: string;
    readonly disabled?: boolean;
}

export class HcmOverflowMenu extends LitElement {
    static override readonly properties = {
        label: { type: String },
        actions: { attribute: false },
        open: { type: Boolean, reflect: true },
    };

    static override readonly styles = [
        adminBase,
        stateLayer,
        touchTarget,
        css`
            :host {
                display: inline-flex;
            }

            .more {
                display: inline-grid;
                place-items: center;
                width: 40px;
                height: 40px;
                padding: 0;
                border: 0;
                border-radius: var(--md-sys-shape-corner-full);
                background: transparent;
                color: var(--md-sys-color-on-surface-variant);
            }
        `,
    ];

    declare label: string;
    declare actions: readonly OverflowAction[];
    declare open: boolean;

    constructor() {
        super();
        this.label = '';
        this.actions = [];
        this.open = false;
    }

    override render(): TemplateResult {
        const none = this.actions.every((action) => action.disabled === true);
        return html`<button
                class="more interactive touch-target"
                part="more-button"
                popovertarget="actions"
                aria-label=${this.label}
                aria-haspopup="menu"
                aria-expanded=${this.open}
                ?disabled=${none}
            >
                <hcm-icon name="more_vert"></hcm-icon>
            </button>
            <hcm-menu id="actions" popover="auto" role="menu" aria-label=${this.label} @toggle=${this.#toggled}>
                ${this.actions.map((action) => this.#item(action))}
            </hcm-menu>`;
    }

    readonly #toggled = (event: Event): void => {
        this.open = (event.target as HTMLElement).matches(':popover-open');
    };

    #item(action: OverflowAction): TemplateResult {
        const choose = (): void => {
            this.renderRoot.querySelector('hcm-menu')?.hidePopover();
            this.open = false;
            this.renderRoot.querySelector<HTMLButtonElement>('.more')?.focus();
            emit(this, 'hcm-action', { id: action.id });
        };
        return html`<button role="menuitem" tabindex="-1" data-action=${action.id} ?disabled=${action.disabled} @click=${choose}>
            <hcm-icon name=${action.icon}></hcm-icon>${action.label}
        </button>`;
    }
}

/** Registers `<hcm-overflow-menu>` and what it renders. */
export function defineHcmOverflowMenu(registry: CustomElementRegistry = customElements): void {
    defineHcmIcon(registry);
    defineHcmMenu(registry);
    defineOnce(registry, HCM_OVERFLOW_MENU_TAG, HcmOverflowMenu);
}

declare global {
    interface HTMLElementTagNameMap {
        'hcm-overflow-menu': HcmOverflowMenu;
    }
}
