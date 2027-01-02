import { LitElement, css, html, type TemplateResult } from 'lit';

import { defineOnce } from './internal.js';
import { parentAcrossShadow } from './scroll-to-row.js';

export const HCM_MENU_TAG = 'hcm-menu';

/** The widest a menu gets (`max-width`): the side is chosen before the menu is laid out. */
const WIDEST = 280;

/** The left and right edges of the pane the button is in (its nearest clipping box), or the window's. */
function paneOf(button: Element): { readonly left: number; readonly right: number } {
    for (let box = parentAcrossShadow(button); box !== null && box !== document.body; box = parentAcrossShadow(box)) {
        if (getComputedStyle(box).overflowX !== 'visible') {
            return box.getBoundingClientRect();
        }
    }
    return { left: 0, right: window.innerWidth };
}

/** The menu ends at its button's right edge, unless that leaves the button's pane further than starting at its left edge does. */
function opensRight(button: Element): boolean {
    const { left, right } = button.getBoundingClientRect();
    const pane = paneOf(button);
    return pane.left - (right - WIDEST) > Math.max(0, left + WIDEST - pane.right);
}

/** Native auto popover. The owner supplies named button[role=menuitem] rows and the invoking button. */
export class HcmMenu extends LitElement {
    static override readonly styles = css`
        :host {
            position: fixed;
            inset: auto;
            position-anchor: auto;
            top: anchor(bottom);
            right: anchor(right);
            position-try-fallbacks:
                flip-block,
                flip-inline,
                flip-block flip-inline;
            box-sizing: border-box;
            min-width: min(112px, 100vw);
            max-width: min(280px, 100vw);
            max-height: var(--hcm-menu-room, 100dvh);
            margin: 0;
            padding: 4px;
            overflow: auto;
            border: 0;
            border-radius: var(--md-sys-shape-corner-large);
            background: var(--md-sys-color-surface-container);
            color: var(--md-sys-color-on-surface);
            box-shadow: var(--md-sys-elevation-level2);
            opacity: 0;
            pointer-events: none;
            transition:
                opacity var(--md-sys-motion-spring-fast-effects-duration) var(--md-sys-motion-spring-fast-effects-easing),
                overlay var(--md-sys-motion-spring-fast-effects-duration) var(--md-sys-motion-spring-fast-effects-easing) allow-discrete,
                display var(--md-sys-motion-spring-fast-effects-duration) var(--md-sys-motion-spring-fast-effects-easing) allow-discrete;
        }

        /* Near its pane's left edge the menu starts at the button's left edge, clear of the navigation beside the pane. */
        :host([data-opens='right']) {
            right: auto;
            left: anchor(left);
        }

        :host(:popover-open) {
            opacity: 1;
            pointer-events: auto;
            transition:
                opacity var(--md-sys-motion-spring-fast-effects-duration) var(--md-sys-motion-spring-fast-effects-easing),
                transform var(--md-sys-motion-spring-fast-spatial-duration) var(--md-sys-motion-spring-fast-spatial-easing);
        }

        @starting-style {
            :host(:popover-open) {
                opacity: 0;
                transform: translateY(-8px);
            }
        }

        ::slotted([role='menuitem']) {
            display: flex;
            align-items: center;
            gap: 12px;
            width: 100%;
            min-height: 48px;
            padding: 8px 12px;
            border: 0;
            border-radius: var(--md-sys-shape-corner-medium);
            background: transparent;
            color: inherit;
            font: inherit;
            text-align: start;
            overflow-wrap: anywhere;
        }

        ::slotted(button:enabled:hover) {
            background: color-mix(in srgb, currentcolor calc(var(--md-sys-state-hover-state-layer-opacity) * 100%), transparent);
        }

        ::slotted(button:enabled:focus-visible) {
            background: color-mix(in srgb, currentcolor calc(var(--md-sys-state-focus-state-layer-opacity) * 100%), transparent);
            outline-offset: -2px;
        }

        ::slotted(button:enabled:active) {
            background: color-mix(in srgb, currentcolor calc(var(--md-sys-state-pressed-state-layer-opacity) * 100%), transparent);
        }

        ::slotted(button:disabled) {
            opacity: 0.38;
        }
    `;

    override render(): TemplateResult {
        return html`<slot></slot>`;
    }

    /**
     * The menu is never taller than the larger space above or below its button, less 8 px to the window's edge: one of the two
     * always holds it, and its last row can be scrolled into the window. It stays in its button's pane.
     */
    readonly #fit = (): void => {
        const button = this.previousElementSibling;
        if (button) {
            const rect = button.getBoundingClientRect();
            this.style.setProperty('--hcm-menu-room', `${String(Math.floor(Math.max(window.innerHeight - rect.bottom, rect.top)) - 8)}px`);
            this.dataset['opens'] = opensRight(button) ? 'right' : 'left';
        }
    };

    readonly #position = (): void => {
        const anchor = this.previousElementSibling;
        if (!anchor) {
            return;
        }
        const rect = anchor.getBoundingClientRect();
        const top = rect.bottom + this.offsetHeight <= window.innerHeight ? rect.bottom : rect.top - this.offsetHeight;
        this.style.top = `${String(Math.max(0, top))}px`;
        const left = opensRight(anchor) ? rect.left : rect.right - this.offsetWidth;
        this.style.left = `${String(Math.max(0, Math.min(left, window.innerWidth - this.offsetWidth)))}px`;
    };

    /** Closes the menu once its button is scrolled out of view: the browser hides it there, and an open menu nobody sees would stay. */
    readonly #watch = new IntersectionObserver((entries) => {
        if (entries.at(-1)?.isIntersecting === false && this.matches(':popover-open')) {
            this.hidePopover();
        }
    });

    override connectedCallback(): void {
        super.connectedCallback();
        this.addEventListener('keydown', this.#navigate);
        this.addEventListener('beforetoggle', this.#fit);
        this.addEventListener('toggle', this.#toggle);
    }

    override disconnectedCallback(): void {
        super.disconnectedCallback();
        this.removeEventListener('keydown', this.#navigate);
        this.removeEventListener('beforetoggle', this.#fit);
        this.removeEventListener('toggle', this.#toggle);
        this.#stopPositioning();
    }

    readonly #toggle = (): void => {
        this.#stopPositioning();
        if (!this.matches(':popover-open')) {
            return;
        }
        if (this.previousElementSibling) {
            this.#watch.observe(this.previousElementSibling);
        }
        window.addEventListener('resize', this.#fit);
        window.addEventListener('scroll', this.#fit, true);
        if (!CSS.supports('top: anchor(bottom)')) {
            this.#position();
            window.addEventListener('resize', this.#position);
            window.addEventListener('scroll', this.#position, true);
        }
        this.#focus(this.querySelector<HTMLButtonElement>('button:enabled'));
    };

    #stopPositioning(): void {
        this.#watch.disconnect();
        window.removeEventListener('resize', this.#fit);
        window.removeEventListener('scroll', this.#fit, true);
        window.removeEventListener('resize', this.#position);
        window.removeEventListener('scroll', this.#position, true);
    }

    readonly #navigate = (event: KeyboardEvent): void => {
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            this.hidePopover();
            if (this.previousElementSibling instanceof HTMLButtonElement) {
                this.previousElementSibling.focus();
            }
            return;
        }
        if (event.key === 'Tab') {
            this.hidePopover();
            return;
        }
        this.#moveFocus(event);
    };

    #moveFocus(event: KeyboardEvent): void {
        const rows = [...this.querySelectorAll<HTMLButtonElement>('button:enabled')];
        const index = rows.indexOf(event.target as HTMLButtonElement);
        const targets: Readonly<Record<string, number>> = {
            ArrowDown: (index + 1) % rows.length,
            ArrowUp: (index + rows.length - 1) % rows.length,
            Home: 0,
            End: rows.length - 1,
        };
        const target = targets[event.key];
        if (target !== undefined) {
            event.preventDefault();
            this.#focus(rows[target]);
        }
    }

    #focus(row: HTMLButtonElement | null | undefined): void {
        if (row) {
            this.querySelector('[tabindex="0"]')?.setAttribute('tabindex', '-1');
            row.tabIndex = 0;
            row.focus();
        }
    }
}

export function defineHcmMenu(registry: CustomElementRegistry = customElements): void {
    defineOnce(registry, HCM_MENU_TAG, HcmMenu);
}

declare global {
    interface HTMLElementTagNameMap {
        'hcm-menu': HcmMenu;
    }
}
