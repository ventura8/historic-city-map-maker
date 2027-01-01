/**
 * The help panel's content (docs/research/viewer-input.md §2), a mode of `<hcm-about-dialog>`: the keys, the switch that
 * turns them off (WCAG 2.1.4, character key shortcuts) and the gamepad's buttons.
 */
import { translate, type ViewerLocale, type MessageKey } from '@hcm/shared';
import { html, type TemplateResult } from 'lit';

import { SHORTCUT_ROWS } from './viewer-keyboard.js';

const PAD_LINES: readonly MessageKey[] = ['input.padMove', 'input.padFocus', 'input.padActs'];

function keyCap(key: string): TemplateResult {
    return html`<kbd>${key}</kbd> `;
}

function shortcutRow(keys: readonly string[], label: string): TemplateResult {
    return html`<li class="words shortcut"><span class="keys">${keys.map(keyCap)}</span><span>${label}</span></li>`;
}

export function renderShortcutsHelp(
    locale: ViewerLocale,
    enabled: boolean,
    onToggle: (event: CustomEvent<{ readonly checked: boolean }>) => void,
): TemplateResult {
    const toggle = translate(locale, 'input.toggle');
    return html`<div class="details">
        <section>
            <p class="switch-line">
                ${toggle} <hcm-switch compact .checked=${enabled} .label=${toggle} @hcm-change=${onToggle}></hcm-switch>
            </p>
            <ul class="rows">
                ${SHORTCUT_ROWS.map(([keys, label]) => shortcutRow(keys, translate(locale, label)))}
            </ul>
            <p class="supporting">${translate(locale, 'input.note')}</p>
        </section>
        <section>
            <h3>${translate(locale, 'input.padTitle')}</h3>
            <ul class="rows">
                ${PAD_LINES.map((line) => html`<li class="words">${translate(locale, line)}</li>`)}
            </ul>
        </section>
    </div>`;
}
