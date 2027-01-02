/**
 * What the scene's page and its order card share (M3 and M4, `docs/research/M4-interfaces.md` §1.7): Setup's USGS step,
 * and the last refusal of an action on a scene (Import on the page, an order action on its card) as an alert. A leaf
 * module: the Imagery area's chunk and the order card's chunk share it.
 */
import type { UiLocale } from '@hcm/shared';
import { html, type TemplateResult } from 'lit';

import { contentText, noticeOf } from '../shell/text.js';
import type { ImageryContext } from './context.js';
import type { ImageryViewState, SceneItemPort } from './imagery-port.js';
import { when, withValue } from './when.js';

/** Setup's USGS step, where the credentials are pasted and the M2M access is watched. */
export function usgsSetupLink(locale: UiLocale): TemplateResult {
    return html`<p><a href="#/setup/usgs">${contentText(locale, 'adminContent.imagery.openUsgsSetup')}</a></p>`;
}

/**
 * Whether a scene's download may start: a SPOT scene's always (M32: the server asks for the CNES key and says where to paste it), a USGS
 * one once USGS approved the account's downloads.
 */
export function downloadsOpen(view: Pick<ImageryViewState, 'usgs'>, spot: boolean): boolean {
    return spot || view.usgs === 'ok';
}

/** The refusals whose cure is the key box under SPOT on Setup's Sources step. */
const KEY_REFUSALS: ReadonlySet<string> = new Set(['apiError.geodes.notConfigured', 'apiError.geodes.keyRefused']);

/** A link to the key's box, when `key` (a refused Import's, or a failed version's) is about the CNES key. */
export function keyLink(locale: UiLocale, key: string): TemplateResult {
    return when(
        KEY_REFUSALS.has(key),
        () => html`<p><a href="#/setup/sources">${contentText(locale, 'adminContent.imagery.sourcesOff.open')}</a></p>`,
    );
}

type SceneRefusalPort = ImageryViewState['importRefusal'];

/** `refused`, when it is this scene's, as an alert (nothing otherwise). */
export function sceneRefusal(context: ImageryContext, refused: SceneRefusalPort, scene: SceneItemPort): TemplateResult {
    return withValue(
        refused?.id === scene.id ? refused.notice : null,
        (notice) =>
            html`<p class="alert" role="alert"><hcm-icon name="error"></hcm-icon><span>${noticeOf(context.locale, notice)}</span></p>
                ${keyLink(context.locale, notice.key)}`,
    );
}
