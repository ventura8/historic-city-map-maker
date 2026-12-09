import type { UiLocale } from '@hcm/shared';
import { html, type TemplateResult } from 'lit';

import { contentText } from '../shell/text.js';

interface Inventory {
    readonly versionId?: string;
    readonly state?: string;
    readonly layerId?: string;
    readonly missingSheets?: readonly string[];
}

/** Where Add sheets goes, when the version has missing sheets and is known; else null. */
function addHref(inventory: Inventory | null): string | null {
    if (inventory?.layerId === undefined || inventory.versionId === undefined || sheetsOf(inventory).length === 0) {
        return null;
    }
    return ['#/imagery/add-sheets', inventory.layerId, inventory.versionId].join('/');
}

function sheetsOf(inventory: Inventory): readonly string[] {
    return inventory.missingSheets ?? [];
}

function laterNote(locale: UiLocale, state: string | undefined): TemplateResult {
    return state === 'published' ? html`` : html`<p>${contentText(locale, 'adminContent.missingSheets.addLater')}</p>`;
}

/** The series and sheets missing from the archive, that the map has gaps there, and Add sheets. */
export function missingSheetsNotice(locale: UiLocale, inventory: Inventory | null): TemplateResult {
    const href = addHref(inventory);
    if (inventory === null || href === null) {
        return html``;
    }
    const sheets = sheetsOf(inventory).join(', ');
    return html`<p>${contentText(locale, 'adminContent.missingSheets.notice', { sheets })}</p>
        ${laterNote(locale, inventory.state)}
        <a href=${href}>${contentText(locale, 'adminContent.missingSheets.add')}</a>`;
}
