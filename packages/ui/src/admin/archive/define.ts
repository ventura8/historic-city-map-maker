/**
 * The `archive` chunk's elements (`docs/research/M20-import-local.md` §8): the Imagery page asks its store to register them
 * (`ImageryIntentsPort.archiveElements`, a dynamic import: the admin's entry and the imagery chunk stay as they were). The scan
 * report is a chunk of its own (`hcm-archive-report`), fetched at once beside it, so the `archive` chunk stays within its budget:
 * the move relocates code, it defers none (both elements are defined before the promise settles).
 */
import { defineHcmButton } from '../../components/button.js';
import { defineOnce } from '../../components/internal.js';
import { defineHcmListFilter } from '../../components/list-filter.js';
import { defineHcmProgress } from '../../components/progress.js';
import { defineHcmSwitch } from '../../components/switch.js';
import { HCM_ARCHIVE_PANEL_TAG, HcmArchivePanel } from './hcm-archive-panel.js';
import { HCM_LOCAL_REPLACE_TAG, HcmLocalReplace } from './hcm-local-replace.js';
import type { HcmArchiveReport } from './hcm-archive-report.js';

/** Registers `<hcm-archive-panel>`, `<hcm-archive-report>` and the kit's elements they render; again, a no-op. */
export async function defineArchiveElements(registry: CustomElementRegistry = customElements): Promise<void> {
    defineHcmButton(registry);
    defineHcmListFilter(registry);
    defineHcmProgress(registry);
    defineHcmSwitch(registry);
    defineOnce(registry, HCM_ARCHIVE_PANEL_TAG, HcmArchivePanel);
    defineOnce(registry, HCM_LOCAL_REPLACE_TAG, HcmLocalReplace);
    const report = await import('./hcm-archive-report.js');
    defineOnce(registry, report.HCM_ARCHIVE_REPORT_TAG, report.HcmArchiveReport);
}

declare global {
    interface HTMLElementTagNameMap {
        'hcm-archive-panel': HcmArchivePanel;
        'hcm-archive-report': HcmArchiveReport;
        'hcm-local-replace': HcmLocalReplace;
    }
}
