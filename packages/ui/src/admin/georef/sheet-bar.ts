/**
 * M20 §24 (`docs/research/M20-import-local.md`): the georeferencer's bar for one sheet of a series: which sheet of how many, its error
 * against the threshold, Previous and Next sheet (links, so the address names the sheet) and Exclude sheet / Include sheet; or, when the
 * address names a sheet the series has not listed, why, and List the sheets.
 */
import type { AdminContentKey } from '@hcm/shared';
import { html, nothing, type TemplateResult } from 'lit';

import { numberText } from '../imagery/imagery-text.js';
import { contentText } from '../shell/text.js';
import type { GeorefContext } from './georef-parts.js';
import type { SheetPort } from './georef-port.js';

function errorText(context: GeorefContext, sheet: SheetPort): TemplateResult {
    const { locale, view } = context;
    if (sheet.errorM === null) {
        return html`<span data-sheet-error="none">${contentText(locale, 'adminContent.georef.sheet.noError')}</span>`;
    }
    const over = sheet.errorM > view.thresholdM;
    const values = { error: numberText(locale, sheet.errorM), threshold: numberText(locale, view.thresholdM) };
    const key = over ? 'adminContent.georef.sheet.errorOver' : 'adminContent.georef.sheet.errorWithin';
    return html`<span data-sheet-error=${over ? 'over' : 'within'}>${contentText(locale, key, values)}</span>`;
}

function link(context: GeorefContext, target: string | null, key: AdminContentKey, rel: string): TemplateResult {
    const label = contentText(context.locale, key);
    if (target === null) {
        return html`<span class="sheet-link" aria-disabled="true">${label}</span>`;
    }
    const href = '#/georef/' + (context.view.versionId ?? '') + '/' + target;
    return html`<a class="sheet-link" rel=${rel} href=${href}>${label}</a>`;
}

/** The address names a sheet the series has not listed: why, and List the sheets. */
function missing(context: GeorefContext): TemplateResult {
    const { locale, intents } = context;
    return html`<section class="sheet-bar" data-state="sheets-missing">
        <p class="note">${contentText(locale, 'adminContent.georef.sheet.missing')}</p>
        <hcm-button variant="filled" data-action="list-sheets" ?disabled=${context.locked} @click=${() => void intents?.listSheets?.()}
            >${contentText(locale, 'adminContent.georef.sheet.list')}</hcm-button
        >
    </section>`;
}

function shownSheet(context: GeorefContext, sheet: SheetPort): TemplateResult {
    const { locale, intents } = context;
    const exclude = sheet.excluded ? 'adminContent.georef.sheet.include' : 'adminContent.georef.sheet.exclude';
    const values = { position: String(sheet.position), total: String(sheet.total), name: sheet.name };
    const place = contentText(locale, 'adminContent.georef.sheet.place', values);
    const note = sheet.excluded
        ? html`<p class="note" data-state="sheet-excluded-note">${contentText(locale, 'adminContent.georef.sheet.excludedNote')}</p>`
        : nothing;
    const previous = link(context, sheet.previous, 'adminContent.georef.sheet.previous', 'prev');
    const next = link(context, sheet.next, 'adminContent.georef.sheet.next', 'next');
    const toggle = (): void => void intents?.excludeSheet?.(!sheet.excluded);
    return html`<section class="sheet-bar" data-state=${sheet.excluded ? 'sheet-excluded' : 'sheet'} aria-label=${place}>
        <p>${place} · ${errorText(context, sheet)}</p>
        ${note}
        <div class="actions">
            ${previous} ${next}
            <hcm-button variant="outlined" data-action="exclude-sheet" ?disabled=${context.locked} @click=${toggle}
                >${contentText(locale, exclude)}</hcm-button
            >
        </div>
    </section>`;
}

/** The bar, when the page fits one sheet, or why no sheet opened; empty on a whole map. */
export function sheetBar(context: GeorefContext): TemplateResult {
    const sheet = context.view.sheet ?? null;
    if (sheet !== null) {
        return shownSheet(context, sheet);
    }
    return context.view.sheetMissing === true ? missing(context) : html``;
}
