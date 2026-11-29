/**
 * A version's native ground resolution on its page: the measured metres per pixel, the image's size and the deepest zoom it
 * supports; a plain warning with the Replace image link when the layer's maximum zoom stops more than one level short, and the
 * same link when a legacy version was never measured.
 */
import { maxzoomShortfall, rasterMaxZoom, type UiLocale } from '@hcm/shared';
import { html, type TemplateResult } from 'lit';

import { contentText } from '../shell/text.js';
import type { VersionViewPort } from './imagery-port.js';
import { when } from './when.js';

function replaceLink(locale: UiLocale, layerId: string): TemplateResult {
    const href = '#/imagery/replace/' + encodeURIComponent(layerId);
    return html`<a href=${href}>${contentText(locale, 'adminContent.imagery.resolutionFix')}</a>`;
}

export function resolutionDetails(locale: UiLocale, version: VersionViewPort): TemplateResult {
    const measurement = version.nativeResolution;
    if (measurement === undefined) {
        return html`<div data-resolution="missing">
            <p>${contentText(locale, 'adminContent.imagery.resolutionMissing')}</p>
            ${replaceLink(locale, version.layerId)}
        </div>`;
    }
    const supported = rasterMaxZoom(measurement.crsMetresPerPixel);
    const params = {
        mpp: new Intl.NumberFormat(locale, { maximumSignificantDigits: 3 }).format(measurement.metresPerPixel),
        width: String(measurement.width),
        height: String(measurement.height),
        zoom: String(supported),
    };
    const short = maxzoomShortfall(version.output?.maxzoom ?? Number.NaN, supported);
    return html`<div data-resolution=${short ? 'short' : 'measured'}>
        <p>${contentText(locale, 'adminContent.imagery.resolution', params)}</p>
        ${when(
            short,
            () =>
                html`<p>${contentText(locale, 'adminContent.imagery.resolutionWarning')}</p>
                    ${replaceLink(locale, version.layerId)}`,
        )}
    </div>`;
}
