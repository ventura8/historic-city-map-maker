/**
 * Romanian texts of an archive series' missing sheets (`packages/ui/src/admin/imagery/missing-sheets.ts`) and of Add sheets
 * (`packages/ui/src/admin/archive/hcm-local-replace.ts`), docs/research/M20-import-local.md. Out of `../admin-imagery/` because that
 * folder is at the 400-line limit. The source of truth for `AdminMissingSheetsKey`; `en.ts` is typed against it. Merged into
 * `translateAdminContent` by `../admin-content/index.ts`. One entry per line (scripts/ci/check_i18n.py). Owner: imagery.
 */
export const ro = {
    // [section missingSheets] owner: imagery; keys adminContent.missingSheets.*
    'adminContent.missingSheets.notice': 'Lipsesc din arhivă: {sheets}. Harta va avea goluri în acele locuri.',
    'adminContent.missingSheets.add': 'Adaugă foi',
    'adminContent.missingSheets.zipPath': 'Calea completă către arhivă',
    'adminContent.missingSheets.seriesZip': 'Pe calculatorul inițial, pune în Descărcări un zip cu foile noi, cu dosarele lor.',
    'adminContent.missingSheets.addLater': 'Poți adăuga foile lipsă după ce această versiune apare pe hartă.',
    // [end missingSheets]
} as const;

export type AdminMissingSheetsKey = keyof typeof ro;
