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
    'adminContent.resolution.lowTitle': 'Imaginea pare mai puțin clară decât originalele hărții, deci nu se publică singură.',
    'adminContent.resolution.why.coarse-for-scale': 'Un pixel acoperă {mpp} m; la scara hărții ar fi cam {expected} m: e micșorată.',
    'adminContent.resolution.why.one-for-series': 'O singură imagine în locul unei hărți din mai multe foi: un mozaic micșorat.',
    'adminContent.resolution.why.coarser-than-live': 'E mai puțin clară decât versiunea de pe hartă: o copie micșorată.',
    'adminContent.resolution.why.maxzoom-short': 'Apropierea maximă se oprește înainte de detaliile imaginii.',
    'adminContent.resolution.lowFix': 'Importă originalele la mărime întreagă. Aprobă doar dacă nu există un original mai clar.',
    'adminContent.resolution.lowConfirm': 'Am verificat: nu există un original mai clar al acestei hărți',
    // [end resolution]
} as const;

export type AdminResolutionKey = keyof typeof ro;
