// Each pair's error at its pin (live use, 2026-12-02: only the table showed it) and the reference map's frame reaching the
// whole city (S-A16-HAPPY-GEOREF-PIN-ERROR, S-A16-BAD-GEOREF-PIN-ERROR-NONE, S-A16-BAD-GEOREF-MAP-ZOOM-FLOOR).
import { errorTagOf, paintPairBadge } from '@hcm/ui/admin/georef/marker-badge';
import { describe, expect, it, vi } from 'vitest';

import { referenceFrame } from '../../src/georef/georef-map.js';
import { errorsOf } from '../../src/georef/tones.js';
import type { GeorefVersion } from '../../src/georef/state.js';

const OWN = [
    [26, 44.4],
    [26.2, 44.5],
] as const;

function georefVersion(reference: GeorefVersion['reference'] = { bounds: OWN, osmPath: null, s2Path: null, s2Date: null }): GeorefVersion {
    return {
        id: 'v1',
        layerId: 'l',
        label: { ro: 'Scan' },
        state: 'needs_gcps',
        scan: null,
        reference,
        crop: null,
        editable: true,
        opening: null,
    };
}

const PALETTE = { marker: '#6750a4', onMarker: '#fff', outline: '#1d1b20', warn: '#625b71', bad: '#b3261e' };

function recordingContext(): { context: CanvasRenderingContext2D; texts: string[] } {
    const texts: string[] = [];
    const context = {
        beginPath: vi.fn(),
        arc: vi.fn(),
        fill: vi.fn(),
        stroke: vi.fn(),
        roundRect: vi.fn(),
        measureText: (text: string) => ({ width: text.length * 6 }),
        fillText: (text: string) => texts.push(text),
    } as unknown as CanvasRenderingContext2D;
    return { context, texts };
}

describe("a pair's error at its pin", () => {
    it('happyPath_theErrorIsDrawnBesideTheBadgeInMetres @S-A16-HAPPY-GEOREF-PIN-ERROR', () => {
        expect(errorsOf({ a: 12.4, b: 3.6 })).toEqual({ a: '12 m', b: '4 m' });
        const { context, texts } = recordingContext();
        paintPairBadge(
            context,
            { x: 10, y: 10 },
            { id: 'a', label: '1', enabled: true, error: '12 m' },
            { selected: false, palette: PALETTE },
        );
        expect(texts).toEqual(['1', '12 m']);
    });

    it('badPath_noFitNoErrorAndNothingDrawn @S-A16-BAD-GEOREF-PIN-ERROR-NONE', () => {
        expect(errorTagOf(undefined)).toBeUndefined();
        expect(errorTagOf(Number.NaN)).toBeUndefined();
        expect(errorsOf({ a: Number.POSITIVE_INFINITY })).toEqual({});
        const { context, texts } = recordingContext();
        paintPairBadge(context, { x: 10, y: 10 }, { id: 'a', label: '1', enabled: false }, { selected: true, palette: PALETTE });
        expect(texts).toEqual(['1']);
    });
});

describe("the reference map's frame", () => {
    it('happyPath_theFrameReachesTheWholeCityAroundTheReferenceWindow @S-A16-HAPPY-GEOREF-MAP-STEADY-DRAG', () => {
        const version = georefVersion();
        const frame = referenceFrame(version, [
            [25.9, 44.3],
            [26.3, 44.6],
        ]);
        expect(frame?.bounds[0][0]).toBeLessThanOrEqual(25.9);
        expect(frame?.bounds[1][1]).toBeGreaterThanOrEqual(44.6);
        expect(frame?.view.center).toEqual(referenceFrame(version)?.view.center);
        expect(referenceFrame(version)?.bounds).toEqual(OWN);
    });

    it('badPath_noReferenceNoFrame @S-A16-BAD-GEOREF-MAP-ZOOM-FLOOR', () => {
        expect(referenceFrame(null, null)).toBeNull();
        expect(referenceFrame(georefVersion(null))).toBeNull();
    });
});
