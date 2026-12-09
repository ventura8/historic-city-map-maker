import type { AdminMissingSheetsKey } from './ro.js';

/**
 * English texts of an archive series' missing sheets and of Add sheets. Typed against the Romanian source of truth (`ro.ts`): a missing
 * or extra key is a type error.
 */
export const en: Readonly<Record<AdminMissingSheetsKey, string>> = {
    // [section missingSheets] owner: imagery; keys adminContent.missingSheets.*
    'adminContent.missingSheets.notice': 'Missing from the archive: {sheets}. The map will have gaps there.',
    'adminContent.missingSheets.add': 'Add sheets',
    'adminContent.missingSheets.zipPath': 'Full path to the archive',
    'adminContent.missingSheets.seriesZip': 'On the original computer, put a zip of the new sheets in Downloads, folders kept.',
    'adminContent.missingSheets.addLater': 'You can add the missing sheets once this version is on the map.',
    // [end missingSheets]
};
