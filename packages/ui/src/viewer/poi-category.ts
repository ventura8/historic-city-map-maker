/**
 * Primary and merged extra categories rendered inside `<hcm-poi-detail>`.
 */
import { categoryLabel, poiIcon, translate, type PoiCategory, type ViewerLocale } from '@hcm/shared';
import { html, type TemplateResult } from 'lit';

import { cssProperties } from '../components/css-properties.js';
import { inkOn } from '../theme/contrast.js';
import { EMPTY } from './empty.js';

/** Category colours come from the manifest (`#rrggbb`, schema-checked); anything else is ignored. */
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

function swatchColor(category: PoiCategory): Readonly<Record<string, string>> {
    return HEX_COLOR.test(category.color) ? { '--hcm-poi-color': category.color, '--hcm-poi-ink': inkOn(category.color) } : {};
}

function renderSwatch(category: PoiCategory): TemplateResult {
    const color = swatchColor(category);
    return html`<span class="swatch" ${cssProperties(color)}><hcm-icon .name=${poiIcon(category.icon)}></hcm-icon></span>`;
}

function renderExtraCategory(category: PoiCategory, locale: ViewerLocale): TemplateResult {
    return html`<li class="category">${renderSwatch(category)}<span>${categoryLabel(category, locale)}</span></li>`;
}

/** Renders the place's primary category with its icon swatch and localised label. */
export function renderCategory(category: PoiCategory | null, locale: ViewerLocale): TemplateResult {
    if (category === null) {
        return EMPTY;
    }
    const label = translate(locale, 'poi.category', { category: categoryLabel(category, locale) });
    return html`<p class="category">${renderSwatch(category)}<span>${label}</span></p>`;
}

/** Renders any additional categories merged into the place from duplicates. */
export function renderExtraCategories(categories: readonly PoiCategory[], locale: ViewerLocale): TemplateResult {
    if (categories.length === 0) {
        return EMPTY;
    }
    return html`<ul class="extra-categories">
        ${categories.map((category) => renderExtraCategory(category, locale))}
    </ul>`;
}
