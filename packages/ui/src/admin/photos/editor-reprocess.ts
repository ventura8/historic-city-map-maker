import { isStaffRole } from '@hcm/shared';
import { html, nothing, type TemplateResult } from 'lit';

import { messageText, photoText } from './photo-text.js';
import type { PlaceInput } from './photos-port.js';

const BUSY: readonly (string | undefined)[] = ['requesting', 'uploading', 'processing'];

/** A request or a new file on its way: a second one now would race it, and the last to end would win. */
function isBusy(phase: string | undefined): boolean {
    return BUSY.includes(phase);
}

function reprocessDisabled(input: PlaceInput): boolean {
    return input.readOnly || isBusy(input.editor.reprocess?.phase) || isBusy(input.editor.replace?.phase);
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
    const { reprocess } = input.editor;
    if (reprocess?.error) {
        return messageText(input.locale, reprocess.error);
    }
    const done = reprocess?.phase === 'done';
    return photoText(input.locale, done ? 'adminContent.photos.reprocess.done' : 'adminContent.photos.reprocess.processing');
}
