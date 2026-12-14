/**
 * Additional categories merged into a place from duplicates: shown below the primary category in `<hcm-poi-editor>`,
 * each with a button to remove it (disabled when `readOnly`).
 */
import { html, type TemplateResult } from 'lit';

import { EMPTY } from '../shell/empty.js';
import type { FieldContext } from './poi-fields.js';
import { localized, poiText } from './poi-text.js';
import type { CategoryItemPort } from './pois-port.js';

function labelOf(id: string, categories: readonly CategoryItemPort[], locale: FieldContext['locale']): string {
    const found = categories.find((category) => category.id === id);
    return found === undefined ? id : localized(locale, found.label);
}

function removeExtra(context: FieldContext, id: string): void {
    const kept = (context.value.extraCategories ?? []).filter((candidate) => candidate !== id);
    context.edit({ extraCategories: kept.length > 0 ? kept : undefined });
}

/** Renders the place's merged `extraCategories`, or nothing when it has none. */
export function extraCategoriesField(context: FieldContext, categories: readonly CategoryItemPort[]): TemplateResult {
    const extras = context.value.extraCategories ?? [];
    if (extras.length === 0) {
        return EMPTY;
    }
    return html`<div class="field extra-categories-field" role="group" aria-labelledby="extra-categories-label">
        <span class="label" id="extra-categories-label">${poiText(context.locale, 'adminContent.pois.field.extraCategories')}</span>
        <ul class="extra-categories">
            ${extras.map((id) => {
                const name = labelOf(id, categories, context.locale);
                return html`<li class="extra-category">
                    <span>${name}</span>
                    <button
                        type="button"
                        class="remove-extra"
                        ?disabled=${context.readOnly}
                        aria-label=${poiText(context.locale, 'adminContent.pois.field.removeExtraCategory', { category: name })}
                        @click=${() => {
                            removeExtra(context, id);
                        }}
                    >
                        <hcm-icon name="close"></hcm-icon>
                    </button>
                </li>`;
            })}
        </ul>
    </div>`;
}
