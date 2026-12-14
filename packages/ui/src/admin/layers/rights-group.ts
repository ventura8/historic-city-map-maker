/**
 * The layer editor's rights (`docs/research/M20-import-local.md` §7; the owner, 2026-11-22): a drawn map's licence and its
 * author, corrected after the import. Changing the licence also swaps the licence named in the attribution, the credit line
 * the public map shows once Update the map runs. "Rights unclear" keeps the layer public with "rights unclear" in its credit
 * and a note asking the owner to get the scan source's permission. "Not set" leaves the layer without rights (USGS frames, linked layers).
 */
import { LAYER_RIGHTS_LICENCES, type LayerDoc, type UiLocale } from '@hcm/shared';
import { html, nothing, type TemplateResult } from 'lit';

import { contentText } from '../shell/text.js';
import type { LayersIntentsPort } from './layers-port.js';

interface RightsContext {
    readonly locale: UiLocale;
    readonly intents: LayersIntentsPort | null;
    readonly readOnly: boolean;
}

/** The publication switch and the rights field share a pane, including on narrow screens. */
export function licencePrompt(locale: UiLocale, readOnly: boolean): TemplateResult {
    const focusLicence = (event: Event): void => {
        const root = (event.currentTarget as HTMLElement).getRootNode() as ShadowRoot;
        root.querySelector<HTMLSelectElement>('#layer-rights-licence')?.focus();
    };
    return html`<p class="note">
        ${contentText(locale, 'adminContent.layers.licenceRequired')}
        <hcm-button variant="text" ?disabled=${readOnly} @click=${focusLicence}
            >${contentText(locale, 'adminContent.layers.licence')}</hcm-button
        >
    </p>`;
}

/** What "Rights unclear" means for the public map. */
function unclearNote(locale: RightsContext['locale']): TemplateResult {
    return html`<p class="note">${contentText(locale, 'adminContent.layers.unclearNote')}</p>`;
}

/** The help under the picker: what is required while unset, and what "Rights unclear" means. */
function licenceNotes(locale: RightsContext['locale'], current: string): TemplateResult {
    return html`<span class="note" id="layer-rights-licence-help"
            >${contentText(locale, current === '' ? 'adminContent.layers.licenceRequired' : 'adminContent.layers.licenceHelp')}</span
        >
        ${current === 'unclear' ? unclearNote(locale) : nothing}`;
}

/** The licence picker: "Not set", the five licences a published layer may carry and "Rights unclear". */
export function licenceSelect(context: RightsContext, layer: LayerDoc): TemplateResult {
    const { locale, intents } = context;
    const current = layer.rights?.licence ?? '';
    const change = (event: Event): void => {
        intents?.setField('rights.licence', (event.target as HTMLSelectElement).value);
    };
    return html`<div class="field">
        <label for="layer-rights-licence">${contentText(locale, 'adminContent.layers.licence')}</label>
        <select
            id="layer-rights-licence"
            aria-describedby="layer-rights-licence-help"
            aria-invalid=${layer.published && current === ''}
            ?disabled=${context.readOnly}
            @change=${change}
        >
            <option value="" ?selected=${current === ''}>${contentText(locale, 'adminContent.layers.licence.none')}</option>
            ${LAYER_RIGHTS_LICENCES.map(
                (licence) =>
                    html`<option value=${licence} ?selected=${current === licence}>
                        ${contentText(locale, `adminContent.layers.licence.${licence}`)}
                    </option>`,
            )}
        </select>
        ${licenceNotes(locale, current)}
    </div>`;
}

/** The rights' two fields as text (none without rights). */
export function rightsTexts(layer: LayerDoc): Readonly<Record<'rights.licence' | 'rights.author', string | undefined>> {
    const rights = layer.rights;
    return { 'rights.licence': rights?.licence, 'rights.author': rights?.author };
}
