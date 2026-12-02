/**
 * M25 (`docs/research/M25-landsat.md`): a Landsat scene's report on its version page, its shift from Sentinel-2, what was done about a
 * systematic shift (lesson 727) and the city's cloud, as a chunk of its own (the admin's `landsat-report-<hash>.js`, through
 * `lazy-landsat.ts`), fetched only on a Landsat version's page, so the version's page chunk (`approval-map`) keeps its budget.
 */
import { landsatClear, type LandsatReport, type UiLocale } from '@hcm/shared';
import { html, type TemplateResult } from 'lit';

import { contentText } from '../shell/text.js';
import { numberText } from './imagery-text.js';
import { withValue } from './when.js';

const CORRECTION_KEYS = {
    applied: 'adminContent.imagery.landsat.moved',
    implausible: 'adminContent.imagery.landsat.implausible',
    unconfirmed: 'adminContent.imagery.landsat.unconfirmed',
} as const;

/** Lesson 727: what was done about a systematic scene's shift (moved onto Sentinel-2, or why not); nothing for any other scene. */
function correctionText(locale: UiLocale, report: LandsatReport): TemplateResult {
    return withValue(report.correction, (correction) => {
        const kind = correction.state === 'applied' ? 'applied' : (correction.reason ?? 'unconfirmed');
        const metres = numberText(locale, Math.round(Math.hypot(correction.eastM, correction.northM)));
        const hint = kind === 'applied' ? '' : ` ${contentText(locale, 'adminContent.imagery.landsat.rejectHint')}`;
        return html`<p class="note" data-correction=${kind}>${contentText(locale, CORRECTION_KEYS[kind], { metres })}${hint}</p>`;
    });
}

/** M25: a Landsat scene's shift from Sentinel-2 and the city's cloud, and why it waits when it is not clear. */
export function landsatText(locale: UiLocale, report: LandsatReport): TemplateResult {
    const offset =
        report.offsetPx === undefined || report.offsetM === undefined
            ? contentText(locale, 'adminContent.imagery.landsat.unchecked')
            : contentText(locale, 'adminContent.imagery.landsat.offset', {
                  pixels: numberText(locale, report.offsetPx),
                  metres: numberText(locale, report.offsetM),
              });
    const clear = landsatClear(report);
    const cloud = contentText(locale, 'adminContent.imagery.landsat.cloud', { percent: numberText(locale, report.cityCloudPct) });
    const held = clear ? '' : html`<p class="alert">${contentText(locale, 'adminContent.imagery.landsat.held')}</p>`;
    return html`<p data-landsat=${clear ? 'clear' : 'held'}>${offset}</p>
        ${correctionText(locale, report)}
        <p class="note">${cloud}</p>
        ${held}`;
}
