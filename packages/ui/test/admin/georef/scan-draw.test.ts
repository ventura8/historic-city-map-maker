// The georeferencer's scan canvas painter (`scan-draw.ts`): sizing, preview and detail tiles, pairs, dragged marker, suggestions,
// pending ghost and half-pair crosses, keyboard crosshair and missing 2D context.
import { afterEach, describe, expect, it, vi } from 'vitest';

import { drawScan, type ScanMarker, type ScanScene } from '../../../src/admin/georef/scan-draw.js';

const MARKERS: readonly ScanMarker[] = [
    { id: 'p1', label: '1', enabled: true, pixel: { x: 40, y: 60 } },
    { id: 'p2', label: '2', enabled: false, pixel: { x: 120, y: 80 } },
];

const SUGGESTIONS: readonly ScanMarker[] = [
    { id: 's1', label: 'a1', enabled: true, pixel: { x: 30, y: 40 } },
    { id: 's2', label: 'a2', enabled: true, pixel: { x: 90, y: 50 } },
];

const canvases: HTMLCanvasElement[] = [];

function makeCanvas(width: number, height: number): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.style.width = `${String(width)}px`;
    canvas.style.height = `${String(height)}px`;
    document.body.append(canvas);
    canvases.push(canvas);
    return canvas;
}

function tinyImage(width: number, height: number): HTMLCanvasElement {
    const source = document.createElement('canvas');
    source.width = width;
    source.height = height;
    return source;
}

function baseScene(overrides: Partial<ScanScene> = {}): ScanScene {
    return {
        image: null,
        view: { scale: 1, offset: { x: 0, y: 0 } },
        previewScale: 0.5,
        markers: [],
        selected: null,
        half: null,
        crosshair: false,
        dragged: null,
        ...overrides,
    };
}

afterEach(() => {
    vi.restoreAllMocks();
    for (const canvas of canvases.splice(0)) {
        canvas.remove();
    }
});

describe('drawScan', () => {
    it('sizes the canvas once and draws preview, detail tiles and rotated transforms', () => {
        const canvas = makeCanvas(200, 120);
        const context = canvas.getContext('2d');
        if (context === null) {
            throw new Error('2D context unavailable');
        }
        const drawImage = vi.spyOn(context, 'drawImage');
        const setTransform = vi.spyOn(context, 'setTransform');
        const preview = tinyImage(16, 16);
        const tile = tinyImage(8, 8);
        const ratio = Math.max(globalThis.devicePixelRatio, 1);

        drawScan(
            canvas,
            baseScene({
                image: preview,
                view: { scale: 2, offset: { x: 10, y: 20 } },
                detail: { scale: 1, pieces: [{ image: tile, x: 4, y: 6 }] },
            }),
        );

        expect(canvas.width).toBe(Math.round(200 * ratio));
        expect(canvas.height).toBe(Math.round(120 * ratio));
        expect(drawImage).toHaveBeenCalledWith(preview, 0, 0);
        expect(drawImage).toHaveBeenCalledWith(tile, 4, 6);

        // Second draw at the same dimensions reuses the backing buffer and applies a non-zero angle.
        drawImage.mockClear();
        setTransform.mockClear();
        drawScan(
            canvas,
            baseScene({
                image: preview,
                view: { scale: 1, offset: { x: 5, y: 15 }, angle: Math.PI / 2 },
            }),
        );

        expect(drawImage).toHaveBeenCalledTimes(1);
        expect(setTransform).toHaveBeenCalledWith(
            expect.closeTo(0, 5),
            expect.closeTo(ratio, 5),
            expect.closeTo(-ratio, 5),
            expect.closeTo(0, 5),
            5 * ratio,
            15 * ratio,
        );
    });

    it('draws suggestions, pairs, dragged marker, pending ghost, half-pair and crosshair', () => {
        const canvas = makeCanvas(200, 120);
        const context = canvas.getContext('2d');
        if (context === null) {
            throw new Error('2D context unavailable');
        }
        const fillText = vi.spyOn(context, 'fillText');
        const moveTo = vi.spyOn(context, 'moveTo');
        const dragged: ScanMarker = { id: 'p1', label: '1', enabled: true, pixel: { x: 200, y: 100 } };

        drawScan(
            canvas,
            baseScene({
                previewScale: 1,
                markers: MARKERS,
                selected: 'p1',
                dragged,
                suggestions: SUGGESTIONS,
                selectedSuggestion: 's1',
                ghost: { x: 70, y: 80 },
                half: { x: 90, y: 100 },
                crosshair: true,
            }),
        );

        // Suggestions a1, a2 and pairs 1 (at dragged pixel 200, 100) and 2 (at original 120, 80).
        expect(fillText).toHaveBeenCalledWith('a1', 30, 40);
        expect(fillText).toHaveBeenCalledWith('a2', 90, 50);
        expect(fillText).toHaveBeenCalledWith('1', 200, 100);
        expect(fillText).toHaveBeenCalledWith('2', 120, 80);
        // Half-pair cross and centre crosshair both draw cross strokes.
        expect(moveTo).toHaveBeenCalled();
    });

    it('draws pairs without dragged override and skips optional overlays when absent', () => {
        const canvas = makeCanvas(160, 100);
        const context = canvas.getContext('2d');
        if (context === null) {
            throw new Error('2D context unavailable');
        }
        const fillText = vi.spyOn(context, 'fillText');

        drawScan(canvas, baseScene({ previewScale: 1, markers: MARKERS, selected: 'p2' }));

        expect(fillText).toHaveBeenCalledWith('1', 40, 60);
        expect(fillText).toHaveBeenCalledWith('2', 120, 80);
    });

    it('returns cleanly when the canvas has no 2D context', () => {
        const canvas = makeCanvas(100, 80);
        vi.spyOn(canvas, 'getContext').mockReturnValue(null);

        expect(() => {
            drawScan(canvas, baseScene({ crosshair: true, half: { x: 10, y: 10 } }));
        }).not.toThrow();
    });
});
