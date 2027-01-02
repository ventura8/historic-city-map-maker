import type { AdminSpotKey } from './ro.js';

/** English texts of CNES's SPOT scenes on the Imagery screens, typed against the Romanian source of truth (`ro.ts`). */
export const en: Readonly<Record<AdminSpotKey, string>> = {
    // [section spot] owner: imagery; keys adminContent.spot.*
    'adminContent.spot.preparing': 'CNES is fetching this image from its archive; it is retried automatically',
    'adminContent.spot.partRefused': '{dataset}: {found} kept; the CNES archive did not answer. The rest comes later, or search again.',
    'adminContent.spot.noPreview': 'There is no preview of a SPOT image here. Its details are above; the CNES site shows the picture.',
    'adminContent.spot.usgsMissing':
        'Only SPOT images are searched: USGS is not connected, so the USGS and Landsat photos this map uses are missing here.',
    'adminContent.spot.filter': 'SPOT',
    'adminContent.spot.dataset.SWH_SPOT123_L1': 'SPOT 1–3 (CNES)',
    'adminContent.spot.dataset.SWH_SPOT4_L1': 'SPOT 4 (CNES)',
    'adminContent.spot.dataset.SWH_SPOT5_L1': 'SPOT 5 (CNES)',
    // [end spot]
};
