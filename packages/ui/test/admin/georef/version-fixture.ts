import type { GeorefVersionPort } from '../../../src/admin/georef/georef-port.js';

export function georefReference(
    overrides: Partial<NonNullable<GeorefVersionPort['reference']>> = {},
): NonNullable<GeorefVersionPort['reference']> {
    return {
        bounds: [
            [25.95, 44.33],
            [26.25, 44.55],
        ],
        ...{ osmPath: 'x/reference-osm.png', s2Path: 'x/reference-s2.jpg', s2Date: '2025-08-03' },
        ...overrides,
    };
}

export function georefVersion(overrides: Partial<GeorefVersionPort> = {}): GeorefVersionPort {
    return {
        ...{ id: 'job-1966', layerId: 'kh-4a-1966', label: { ro: 'KH-4A Corona, 12 iulie 1966', en: 'KH-4A Corona, 12 July 1966' } },
        ...{ state: 'needs_gcps', scan: { width: 2000, height: 1000, previewScale: 0.5, previewPath: 'x/scan-preview.jpg' } },
        reference: georefReference(),
        editable: true,
        ...overrides,
    };
}
