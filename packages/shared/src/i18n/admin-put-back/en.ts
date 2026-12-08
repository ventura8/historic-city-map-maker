import type { AdminPutBackKey } from './ro.js';

/**
 * English texts of the question before Put back this version (`packages/ui/src/admin/imagery/make-live-question.ts`).
 * Typed against the Romanian source of truth (`ro.ts`): a missing or extra key is a type error.
 */
export const en: Readonly<Record<AdminPutBackKey, string>> = {
    // [section putBack] owner: imagery; keys adminContent.putBack.*
    'adminContent.putBack.body': 'Shows {chosen} ({chosenError}) instead of {live} ({liveError}). The current one stays and can return.',
    'adminContent.putBack.metres': 'checkpoint error {metres} m',
    'adminContent.putBack.unmeasured': 'checkpoint error not measured',
    'adminContent.putBack.now': 'the version shown now',
    // [end putBack]
};
