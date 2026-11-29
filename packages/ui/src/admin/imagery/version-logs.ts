/** A version's job log on its page (`version-detail.ts`): one line per entry, its time, its step and its message, as text. */
import type { UiLocale } from '@hcm/shared';
import { html, type TemplateResult } from 'lit';

import { formatWhen } from '../editing/states.js';
import { stepNameText } from '../jobs/job-text.js';
import { contentText } from '../shell/text.js';
import type { JobLogLinePort } from './imagery-port.js';

function line(locale: UiLocale, entry: JobLogLinePort): TemplateResult {
    const step = entry.step === null ? '' : `${stepNameText(locale, entry.step)}: `;
    return html`<li class="note" data-seq=${entry.seq}>${formatWhen(locale, entry.at)} · ${step}${entry.message}</li>`;
}

export function logs(locale: UiLocale, lines: readonly JobLogLinePort[]): TemplateResult {
    if (lines.length === 0) {
        return html`<p class="note">${contentText(locale, 'adminContent.jobs.noLog')}</p>`;
    }
    return html`<ol class="rows log" aria-label=${contentText(locale, 'adminContent.jobs.log')}>
        ${lines.map((entry) => line(locale, entry))}
    </ol>`;
}
