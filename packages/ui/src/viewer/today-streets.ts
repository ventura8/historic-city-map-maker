import type { ViewerLocale } from '@hcm/shared';
import { translateMapLabels } from '@hcm/shared/map-labels';
import { html, type TemplateResult } from 'lit';

export function todayStreetsControl(host: HTMLElement, checked: boolean | null, locale: ViewerLocale): TemplateResult {
    if (checked === null) {
        return html``;
    }
    const label = translateMapLabels(locale, 'mapLabels.todayStreets');
    const change = (event: CustomEvent<{ checked: boolean }>): void => {
        event.stopPropagation();
        host.dispatchEvent(new CustomEvent('hcm-today-streets', { bubbles: true, composed: true, detail: event.detail }));
    };
    return html`<div class="labels">
        <ul class="rows">
            <li>
                <span>${label}</span>
                <hcm-switch compact .checked=${checked} .label=${label} @hcm-change=${change}></hcm-switch>
            </li>
        </ul>
    </div>`;
}
