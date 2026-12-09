/**
 * Duplicate-place warning dialog: shown when saving a place whose name matches or closely resembles another place
 * within 50 m, offering Open the other place, Merge into it (keeping both categories and moving photos/media),
 * Save anyway, or Cancel.
 */
import type { UiLocale } from '@hcm/shared';
import { html, type TemplateResult } from 'lit';

import { localized, poiText } from './poi-text.js';
import type { CategoryItemPort, DuplicatePlacePort } from './pois-port.js';

/** Category label for a duplicate place, falling back to its id. */
function duplicateCategory(locale: UiLocale, categoryId: string, categories: readonly CategoryItemPort[]): string {
    const match = categories.find((item) => item.id === categoryId);
    return match === undefined ? categoryId : localized(locale, match.label);
}

export interface DuplicateDialogHandlers {
    readonly open: (id: string) => void;
    readonly merge: () => void;
    readonly saveAnyway: () => void;
    readonly close: () => void;
}

/** Duplicate-place warning dialog: shows the matching place and offers Open, Merge, Save anyway or Cancel. */
export function duplicateDialog(
    locale: UiLocale,
    duplicate: DuplicatePlacePort | null | undefined,
    categories: readonly CategoryItemPort[],
    handlers: DuplicateDialogHandlers,
): TemplateResult {
    const active = duplicate ?? null;
    const title = active === null ? '' : localized(locale, active.title);
    const category = active === null ? '' : duplicateCategory(locale, active.category, categories);
    const distance = active === null ? '0' : String(active.distanceM);
    return html`<hcm-dialog
        class="duplicate-dialog"
        .open=${active !== null}
        .headline=${poiText(locale, 'adminContent.pois.duplicate.title')}
        .closeLabel=${poiText(locale, 'adminContent.common.cancel')}
        @hcm-close=${handlers.close}
    >
        <p>${poiText(locale, 'adminContent.pois.duplicate.body', { title, category, distance })}</p>
        <hcm-button slot="actions" variant="text" @click=${handlers.close}>${poiText(locale, 'adminContent.common.cancel')}</hcm-button>
        <hcm-button slot="actions" variant="text" class="duplicate-save-anyway" @click=${handlers.saveAnyway}
            >${poiText(locale, 'adminContent.pois.duplicate.saveAnyway')}</hcm-button
        >
        <hcm-button
            slot="actions"
            variant="outlined"
            class="duplicate-open"
            @click=${() => {
                if (active !== null) {
                    handlers.open(active.id);
                }
            }}
            >${poiText(locale, 'adminContent.pois.duplicate.open')}</hcm-button
        >
        <hcm-button slot="actions" variant="filled" class="duplicate-merge" @click=${handlers.merge}
            >${poiText(locale, 'adminContent.pois.duplicate.merge')}</hcm-button
        >
    </hcm-dialog>`;
}
