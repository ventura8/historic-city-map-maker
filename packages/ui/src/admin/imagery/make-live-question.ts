/**
 * Put back this version (lesson 759, follow-up of 2026-12-08): the question before `imagery.makeLive` names the version put back and the
 * one on the map now, each with its checkpoint error, so the owner sees which fit is the better one before choosing.
 */
import type { UiLocale } from '@hcm/shared';

import { contentText } from '../shell/text.js';
import type { VersionPagePort, VersionViewPort } from './imagery-port.js';
import { labelText, numberText } from './imagery-text.js';

/** A version as the question names it: its label and its date (or year). */
function versionName(locale: UiLocale, version: VersionViewPort): string {
    return `${labelText(version.label, locale)} (${version.date ?? String(version.year)})`;
}

/** Its checkpoint error in metres, or that it was not measured. */
function errorText(locale: UiLocale, version: VersionViewPort): string {
    const metres = version.georef?.checkpointRmseM ?? null;
    return metres === null
        ? contentText(locale, 'adminContent.imagery.confirm.makeLiveUnmeasured')
        : contentText(locale, 'adminContent.imagery.confirm.makeLiveMetres', { metres: numberText(locale, metres) });
}

/** The version put back: empty while it is not read yet. */
function chosenParams(locale: UiLocale, chosen: VersionViewPort | null): Readonly<Record<string, string>> {
    return chosen === null
        ? { chosen: '', chosenError: '' }
        : { chosen: versionName(locale, chosen), chosenError: errorText(locale, chosen) };
}

/** The version on the map now: named in general words while the layer shows none or it is not read yet. */
function liveParams(locale: UiLocale, live: VersionViewPort | null): Readonly<Record<string, string>> {
    return live === null
        ? {
              live: contentText(locale, 'adminContent.imagery.confirm.makeLiveNow'),
              liveError: contentText(locale, 'adminContent.imagery.confirm.makeLiveUnmeasured'),
          }
        : { live: versionName(locale, live), liveError: errorText(locale, live) };
}

/** The question's words: the version put back and the one on the map now, each with its checkpoint error. */
export function makeLiveParams(locale: UiLocale, page: VersionPagePort | null): Readonly<Record<string, string>> {
    if (page === null) {
        return { ...chosenParams(locale, null), ...liveParams(locale, null) };
    }
    return { ...chosenParams(locale, page.version.doc?.data ?? null), ...liveParams(locale, page.live ?? null) };
}
