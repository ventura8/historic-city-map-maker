import type { AdminResolutionKey } from './ro.js';

/**
 * English texts of a version's native ground resolution on its page (`packages/ui/src/admin/imagery/resolution-details.ts`).
 * Typed against the Romanian source of truth (`ro.ts`): a missing or extra key is a type error.
 */
export const en: Readonly<Record<AdminResolutionKey, string>> = {
    // [section resolution] owner: imagery; keys adminContent.resolution.*
    'adminContent.resolution.measured': 'Ground resolution: {mpp} m/px · {width} × {height} px · Supported zoom: {zoom}',
    'adminContent.resolution.missing': 'This version predates resolution measuring. Replace the layer image to measure it.',
    'adminContent.resolution.short': 'The map hides detail because its maximum zoom is too low. Replace the layer image.',
    'adminContent.resolution.fix': 'Replace the layer image',
    'adminContent.resolution.lowTitle': 'This image looks less sharp than the map’s originals, so it is not published on its own.',
    'adminContent.resolution.why.coarse-for-scale': 'A pixel covers {mpp} m; at this map’s scale about {expected} m: it was shrunk.',
    'adminContent.resolution.why.one-for-series': 'One picture replaces a map made of many sheets: a mosaic of shrunk sheets.',
    'adminContent.resolution.why.coarser-than-live': 'It is less sharp than the version on the map: a smaller copy.',
    'adminContent.resolution.why.maxzoom-short': 'The deepest zoom stops before the detail the image holds.',
    'adminContent.resolution.lowFix': 'Import the originals at full size. Approve only if no sharper original exists.',
    'adminContent.resolution.lowConfirm': 'I checked: no sharper original of this map exists',
    // [end resolution]
};
