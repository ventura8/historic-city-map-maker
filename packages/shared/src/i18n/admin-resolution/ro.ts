/**
 * Romanian texts of a version's native ground resolution on its page (`packages/ui/src/admin/imagery/resolution-details.ts`):
 * the measured pixel size, the image's size and the deepest zoom it supports. Out of `../admin-imagery/` because that folder
 * is at the 400-line limit. The source of truth for `AdminResolutionKey`; `en.ts` is typed against it. Merged into
 * `translateAdminContent` by `../admin-content/index.ts`. One entry per line (scripts/ci/check_i18n.py). Owner: imagery.
 */
export const ro = {
    // [section resolution] owner: imagery; keys adminContent.resolution.*
    'adminContent.resolution.measured': 'Rezoluție pe teren: {mpp} m/px · {width} × {height} px · Apropiere posibilă: {zoom}',
    'adminContent.resolution.missing': 'Versiunea e mai veche decât măsurarea rezoluției. Înlocuiește imaginea ca s-o măsori.',
    'adminContent.resolution.short': 'Harta nu arată toate detaliile: apropierea maximă e prea mică. Înlocuiește imaginea stratului.',
    'adminContent.resolution.fix': 'Înlocuiește imaginea stratului',
    // [end resolution]
} as const;

export type AdminResolutionKey = keyof typeof ro;
