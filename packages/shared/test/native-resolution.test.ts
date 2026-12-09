import { describe, expect, it } from 'vitest';

import { maxzoomShortfall, rasterMaxZoom, supportedMaxZoom } from '../src/native-resolution.js';

describe('native ground resolution', () => {
    it('uses latitude and allows one zoom level of rounding', () => {
        expect(supportedMaxZoom(1, 44.43)).toBe(17);
        expect(supportedMaxZoom(0.429, 44.43)).toBe(18);
        expect(rasterMaxZoom(1)).toBe(17);
        // A building plan at 0.03 m a pixel (Hotel Dunărea) holds detail down to z22, Mapbox's last raster zoom; nothing goes deeper.
        expect(supportedMaxZoom(0.03, 44.43)).toBe(22);
        expect(supportedMaxZoom(0.001, 44.43)).toBe(22);
        expect(maxzoomShortfall(15, 16)).toBe(false);
        expect(maxzoomShortfall(14, 16)).toBe(true);
        expect(maxzoomShortfall(0, 2)).toBe(true);
    });

    it.each([0, NaN, -1])('rejects invalid pixel sizes (%s)', (value) => {
        expect(supportedMaxZoom(value, 0)).toBeNull();
    });

    it('ignores unknown measurements and invalid zooms', () => {
        expect(supportedMaxZoom(1, 90)).toBeNull();
        expect(supportedMaxZoom(1, NaN)).toBeNull();
        expect(maxzoomShortfall(-1, 10)).toBe(false);
        expect(maxzoomShortfall(NaN, 10)).toBe(false);
        expect(maxzoomShortfall(1, null)).toBe(false);
        expect(maxzoomShortfall(1, NaN)).toBe(false);
    });
});
