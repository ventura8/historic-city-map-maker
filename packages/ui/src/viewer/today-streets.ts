import { translate, type ViewerLocale } from '@hcm/shared';
import { translateMapLabels } from '@hcm/shared/map-labels';
import { html, type TemplateResult } from 'lit';

export function todayStreetsControl(host: HTMLElement, checked: boolean | null, locale: ViewerLocale): TemplateResult {
    return layerSwitch(host, checked, translateMapLabels(locale, 'mapLabels.todayStreets'), 'hcm-today-streets');
}

export function featuredSitesControl(host: HTMLElement, checked: boolean | null, locale: ViewerLocale): TemplateResult {
    return layerSwitch(host, checked, translate(locale, 'layers.featuredSites'), 'hcm-featured-sites');
}

function layerSwitch(host: HTMLElement, checked: boolean | null, label: string, eventName: string): TemplateResult {
    if (checked === null) {
        return html``;
    }
    const change = (event: CustomEvent<{ checked: boolean }>): void => {
        event.stopPropagation();
        host.dispatchEvent(new CustomEvent(eventName, { bubbles: true, composed: true, detail: event.detail }));
    };
    return html`<div class="labels">
        <ul>
            <li>
                <span>${label}</span>
                <hcm-switch compact .checked=${checked} .label=${label} @hcm-change=${change}></hcm-switch>
            </li>
        </ul>
    </div>`;
}
