import { html, type TemplateResult } from 'lit';

import { contentText } from '../shell/text.js';
import type { ImageryContext } from './context.js';

async function openYear(context: ImageryContext, year: number): Promise<void> {
    const versionId = await context.intents?.importSentinel(year);
    if (versionId) {
        context.go(['version', versionId]);
    }
}

export function sentinelYears(context: ImageryContext): TemplateResult {
    const current = new Date().getUTCFullYear();
    const years = Array.from({ length: current - 2014 }, (_, index) => current - index);
    const action = contentText(context.locale, 'adminContent.layers.sentinelImport');
    return html`<details class="pane" data-sentinel-years>
        <summary>${action}</summary>
        <div class="actions">
            ${years.map(
                (year) =>
                    html`<hcm-button ?disabled=${context.readOnly} @click=${() => void openYear(context, year)}>
                        ${action} ${year}
                    </hcm-button>`,
            )}
        </div>
    </details>`;
}
