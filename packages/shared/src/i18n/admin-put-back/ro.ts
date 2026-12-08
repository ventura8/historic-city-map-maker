/**
 * Romanian texts of the question before Put back this version (`packages/ui/src/admin/imagery/make-live-question.ts`, lesson 889): the
 * version put back and the one on the map now, each with its checkpoint error. Out of `../admin-imagery/` because that folder is at the
 * 400-line limit. The source of truth for `AdminPutBackKey`; `en.ts` is typed against it. Merged into `translateAdminContent` by
 * `../admin-content/index.ts`. One entry per line (scripts/ci/check_i18n.py). Owner: imagery.
 */
export const ro = {
    // [section putBack] owner: imagery; keys adminContent.putBack.*
    'adminContent.putBack.body': 'Arată {chosen} ({chosenError}) în locul {live} ({liveError}). Cea de acum rămâne și poate reveni.',
    'adminContent.putBack.metres': 'eroare la punctele de control {metres} m',
    'adminContent.putBack.unmeasured': 'eroare la punctele de control nemăsurată',
    'adminContent.putBack.now': 'versiunii de acum',
    // [end putBack]
} as const;

export type AdminPutBackKey = keyof typeof ro;
