/**
 * M20 §30 (`docs/research/M20-import-local.md`; the 1:2000 plan of 1994, published from a mosaic of shrunk sheets): an archive version
 * whose pixels look coarser than its originals says why on its approval card, each reason in plain words, how to fix it (import the
 * original sheets at full size, with the Replace the layer image link), and asks the owner to tick that no sharper original exists.
 * Approve stays put until the box is ticked (`lowResolutionHeld`); the page then sends `acceptLowResolution`.
 */
import { resolutionConcerns, type UiLocale } from '@hcm/shared';
import { html, type TemplateResult } from 'lit';

import { EMPTY } from '../shell/empty.js';
import { contentText } from '../shell/text.js';
import type { VersionViewPort } from './imagery-port.js';

type LowResolutionReason = ReturnType<typeof resolutionConcerns>[number];

function figure(locale: UiLocale, value: number | undefined): string {
    return value === undefined ? '–' : new Intl.NumberFormat(locale, { maximumSignificantDigits: 2 }).format(value);
}

function fieldId(version: VersionViewPort): string {
    return `low-resolution-${version.id}`;
}

function reasonText(locale: UiLocale, version: VersionViewPort, reason: LowResolutionReason): TemplateResult {
    const measured = version.nativeResolution;
    const params = { mpp: figure(locale, measured?.metresPerPixel), expected: figure(locale, measured?.expectedMetresPerPixel) };
    const key = `adminContent.resolution.why.${reason}` as const;
    return html`<li data-concern=${reason}>${contentText(locale, key, params)}</li>`;
}

/** The card's block: nothing for a version with no concern. */
export function lowResolutionBlock(locale: UiLocale, version: VersionViewPort, disabled: boolean): TemplateResult {
    const reasons = resolutionConcerns(version);
    if (reasons.length === 0) {
        return EMPTY;
    }
    const id = fieldId(version);
    const replace = '#/imagery/replace/' + encodeURIComponent(version.layerId);
    return html`<div data-resolution-check="low">
        <p class="alert">${contentText(locale, 'adminContent.resolution.lowTitle')}</p>
        <ul>
            ${reasons.map((reason) => reasonText(locale, version, reason))}
        </ul>
        <p class="note">${contentText(locale, 'adminContent.resolution.lowFix')}</p>
        <a href=${replace} data-action="replace-image">${contentText(locale, 'adminContent.resolution.fix')}</a>
        <label class="choice"
            ><input type="checkbox" id=${id} required ?disabled=${disabled} data-low-resolution-ok />
            ${contentText(locale, 'adminContent.resolution.lowConfirm')}</label
        >
    </div>`;
}

/**
 * True when Approve must wait: the version has a concern and its box is not ticked; the browser then points at the box. `event` is
 * Approve's click, whose root holds the box.
 */
export function lowResolutionHeld(event: Event, version: VersionViewPort): boolean {
    if (resolutionConcerns(version).length === 0) {
        return false;
    }
    const root = (event.currentTarget as HTMLElement).getRootNode() as ParentNode;
    const box = root.querySelector<HTMLInputElement>(`#${fieldId(version)}`);
    if (box?.checked === true) {
        return false;
    }
    box?.reportValidity();
    return true;
}
