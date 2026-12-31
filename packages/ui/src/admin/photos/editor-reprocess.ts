import { isStaffRole } from '@hcm/shared';
import { html, nothing, type TemplateResult } from 'lit';

import { messageText, photoText } from './photo-text.js';
import type { PlaceInput } from './photos-port.js';

function reprocessDisabled(input: PlaceInput): boolean {
    return input.readOnly || input.editor.reprocess?.phase === 'requesting' || input.editor.replace?.phase === 'uploading';
}

/** Only city admins can request copies from a kept original. */
export function reprocessAction(input: PlaceInput): TemplateResult {
    const { editor, locale, intents } = input;
    if (!editor.hasOriginal || !isStaffRole(editor.role)) {
        return html``;
    }
    return html`<hcm-button variant="text" ?disabled=${reprocessDisabled(input)} @click=${() => void intents?.reprocess()}
        >${photoText(locale, 'adminContent.photos.reprocess.action')}</hcm-button
    >`;
}

/** The missing original offers the existing replacement chooser directly. */
export function reprocessStatus(input: PlaceInput, chooseFile: () => void): TemplateResult {
    const { editor, locale } = input;
    const state = editor.reprocess;
    if (state === null) {
        return html``;
    }
    const missing = state.error === 'apiError.notFound';
    const text = missing ? photoText(locale, 'adminContent.photos.reprocess.missing') : reprocessMessage(input);
    return html`<div class="banner" role="status">
        <p>${text}</p>
        ${
            missing
                ? html`<hcm-button variant="tonal" ?disabled=${input.readOnly} @click=${chooseFile}
                      >${photoText(locale, 'adminContent.photos.editor.replace')}</hcm-button
                  >`
                : nothing
        }
    </div>`;
}

function reprocessMessage(input: PlaceInput): string {
    const error = input.editor.reprocess?.error ?? null;
    return error === null ? photoText(input.locale, 'adminContent.photos.reprocess.processing') : messageText(input.locale, error);
}
