// Delete archive on an archive's report (the owner, 2026-12-03; docs/research/M20-import-local.md §25): the question names the archive,
// only Confirm deletes, and an imported archive's button is off with the reason.
import { afterEach, describe, expect, it } from 'vitest';

import { cleanup } from '../../helpers.js';
import { deep, updated } from '../shell/fake-app.js';
import { ARCHIVE, FakeHost, SERIES, button, report, t, view } from './archive-world.js';

describe('<hcm-archive-report>: Delete archive', () => {
    afterEach(cleanup);

    it('happyPath_deleteArchiveAsksWithItsNameAndOnlyConfirmDeletes @S-A121-HAPPY-DELETE-ARCHIVE', async () => {
        const host = new FakeHost();
        const element = await report(host);
        const dialog = deep(element, 'hcm-confirm-dialog') as HTMLElement & { open: boolean; headline: string; body: string };
        const ask = async (answer: string): Promise<void> => {
            deep(button(element, '[data-delete-archive]'), 'button').click();
            await updated(element);
            expect([dialog.open, dialog.headline.includes('harti.zip'), dialog.body.includes(ARCHIVE)]).toEqual([true, true, true]);
            dialog.dispatchEvent(new CustomEvent(answer));
            await updated(element);
            expect(dialog.open).toBe(false);
        };
        await ask('hcm-cancel');
        expect(host.feed.calls).not.toContain('deleteArchive');
        await ask('hcm-confirm');
        expect(host.feed.calls).toContain('deleteArchive');
    });

    it('badPath_anImportedArchiveDisablesDeleteAndSaysWhy @S-A121-BAD-DELETE-ARCHIVE-IMPORTED', async () => {
        const shown = { name: 'harti.zip', files: 1, bytes: 1, series: SERIES, skipped: [], imported: true, importedSeries: [] };
        const element = await report(new FakeHost(view({ open: { id: ARCHIVE, status: 'ready', report: shown } })));
        expect(button(element, '[data-delete-archive]').disabled).toBe(true);
        expect(deep(element, '[data-delete-why]').textContent).toBe(t('adminArchive.delete.imported'));
    });
});
