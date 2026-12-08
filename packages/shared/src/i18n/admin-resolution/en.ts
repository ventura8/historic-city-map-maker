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
    // [end resolution]
};
