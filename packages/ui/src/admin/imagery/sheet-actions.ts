/**
 * M20 §24 (`docs/research/M20-import-local.md`): a series' version page offers Fit sheet by sheet (the georeferencer on its first sheet)
 * and Draw with each sheet's points (`imagery.applySheets`, through the page's own action button, `draw`).
 */
import { html, type TemplateResult } from 'lit';

import type { UiLocale } from '@hcm/shared';

import { contentText } from '../shell/text.js';
import type { VersionViewPort } from './imagery-port.js';

/** A series on the map, waiting for approval or parked for points is fitted sheet by sheet. */
const SHEET_STATES: ReadonlySet<string> = new Set(['published', 'awaiting_approval', 'needs_gcps']);

/** Whether the version is a series that can be fitted sheet by sheet. */
export function sheetsOffered(version: VersionViewPort | null): version is VersionViewPort {
    return version?.origin === 'archive' && version.hasScan && SHEET_STATES.has(version.state);
}

/** Fit sheet by sheet, then the page's Draw with each sheet's points button. */
export function sheetButtons(
    locale: UiLocale,
    version: VersionViewPort | null,
    draw: (offered: boolean) => TemplateResult,
): TemplateResult {
    if (!sheetsOffered(version)) {
        return html``;
    }
    const href = '#/georef/' + encodeURIComponent(version.id) + '/s0000';
    const open = html`<a class="sheets-link" href=${href} data-action="fit-sheets"
        >${contentText(locale, 'adminContent.georef.sheet.fitSheets')}</a
    >`;
    return html`${open} ${draw(true)}`;
}
