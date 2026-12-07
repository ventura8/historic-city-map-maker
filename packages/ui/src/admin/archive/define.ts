/**
 * The `archive` chunk's elements (`docs/research/M20-import-local.md` §8): the Imagery page asks its store to register them
 * (`ImageryIntentsPort.archiveElements`, a dynamic import: the admin's entry and the imagery chunk stay as they were). The scan
 * report is a chunk of its own (`hcm-archive-report`), fetched at once beside it, so the `archive` chunk stays within its budget:
 * the move relocates code, it defers none (both elements are defined before the promise settles). Replace layers from files on a
 * computer (`hcm-local-replace`, M20 §23) and the report's layer list (`hcm-layer-choice`) are chunks of their own the same way, fetched beside the report.
 */
import { defineHcmButton } from '../../components/button.js';
import { defineOnce } from '../../components/internal.js';
import { defineHcmListFilter } from '../../components/list-filter.js';
import { defineHcmProgress } from '../../components/progress.js';
import { defineHcmSwitch } from '../../components/switch.js';
import { defineHcmConfirmDialog } from '../editing/hcm-confirm-dialog.js';
import { HCM_ARCHIVE_PANEL_TAG, HcmArchivePanel } from './hcm-archive-panel.js';
import type { HcmArchiveReport } from './hcm-archive-report.js';
import type { HcmLocalReplace } from './hcm-local-replace.js';

/** Registers `<hcm-archive-panel>`, `<hcm-archive-report>`, `<hcm-local-replace>`, `<hcm-layer-choice>` and the kit's elements they render; again, a no-op. */
export async function defineArchiveElements(registry: CustomElementRegistry = customElements): Promise<void> {
    defineHcmButton(registry);
    defineHcmListFilter(registry);
    defineHcmProgress(registry);
    defineHcmSwitch(registry);
    defineHcmConfirmDialog(registry);
    defineOnce(registry, HCM_ARCHIVE_PANEL_TAG, HcmArchivePanel);
    const [report, replace, choice] = await Promise.all([
        import('./hcm-archive-report.js'),
        import('./hcm-local-replace.js'),
        import('./hcm-layer-choice.js'),
    ]);
    defineOnce(registry, report.HCM_ARCHIVE_REPORT_TAG, report.HcmArchiveReport);
    defineOnce(registry, replace.HCM_LOCAL_REPLACE_TAG, replace.HcmLocalReplace);
    defineOnce(registry, choice.HCM_LAYER_CHOICE_TAG, choice.HcmLayerChoice);
}

declare global {
    interface HTMLElementTagNameMap {
        'hcm-archive-panel': HcmArchivePanel;
        'hcm-archive-report': HcmArchiveReport;
        'hcm-local-replace': HcmLocalReplace;
    }
}
