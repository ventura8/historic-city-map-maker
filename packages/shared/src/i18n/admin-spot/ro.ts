/**
 * Romanian texts of CNES's SPOT scenes on the Imagery screens (M32, `docs/research/M32-spot.md`): their chip, their datasets' names and
 * what a search or a download waits for. Out of `../admin-imagery/` because that folder is at the 400-line limit. The source of truth for
 * `AdminSpotKey`; `en.ts` is typed against it. One entry per line (scripts/ci/check_i18n.py). Owner: imagery.
 */
export const ro = {
    // [section spot] owner: imagery; keys adminContent.spot.*
    'adminContent.spot.preparing': 'CNES aduce imaginea din arhiva sa; reîncercăm automat',
    'adminContent.spot.partRefused': '{dataset}: {found} păstrate; arhiva CNES nu a răspuns. Restul vine mai târziu, sau caută din nou.',
    'adminContent.spot.noPreview': 'Aici nu există previzualizare pentru o imagine SPOT. Detaliile sunt mai sus; o poți vedea la CNES.',
    'adminContent.spot.usgsMissing':
        'Se caută doar imagini SPOT: USGS nu este conectat, deci fotografiile USGS și Landsat alese pentru hartă lipsesc de aici.',
    'adminContent.spot.filter': 'SPOT',
    'adminContent.spot.dataset.SWH_SPOT123_L1': 'SPOT 1–3 (CNES)',
    'adminContent.spot.dataset.SWH_SPOT4_L1': 'SPOT 4 (CNES)',
    'adminContent.spot.dataset.SWH_SPOT5_L1': 'SPOT 5 (CNES)',
    // [end spot]
} as const;

export type AdminSpotKey = keyof typeof ro;
