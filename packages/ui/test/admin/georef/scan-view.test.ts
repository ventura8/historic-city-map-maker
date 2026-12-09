import { describe, expect, it } from 'vitest';

import { PAIR_HIT_RADIUS } from '../../../src/admin/georef/marker-badge.js';
import {
    centredView,
    fitView,
    hitPair,
    MAX_ZOOM,
    openedView,
    paneCentre,
    paneToScan,
    panView,
    resizedView,
    rotateView,
    scanToPane,
    zoomView,
} from '../../../src/admin/georef/scan-view.js';

describe('scan-view', () => {
    it('happyPath_fitViewCentresWidthAndHeightLimitedImages', () => {
        const wide = fitView({ width: 400, height: 400 }, { width: 800, height: 400 });
        expect(wide).toEqual({ scale: 0.5, offset: { x: 0, y: 100 } });

        const tall = fitView({ width: 400, height: 400 }, { width: 200, height: 800 });
        expect(tall).toEqual({ scale: 0.5, offset: { x: 150, y: 0 } });
    });

    it('badPath_fitViewGuardsZeroSizedImage', () => {
        const view = fitView({ width: 200, height: 100 }, { width: 0, height: 0 });
        expect(view).toEqual({ scale: 100, offset: { x: 100, y: 50 } });
    });

    it('happyPath_paneCentreReturnsScanPixelAtPaneMiddle', () => {
        const pane = { width: 400, height: 200 };
        const view = fitView(pane, { width: 400, height: 200 });
        expect(paneCentre(view, pane, { width: 800, height: 400 }, 0.5)).toEqual({ x: 400, y: 200 });
    });

    it('badPath_paneCentreFallsBackToScanMiddleWhenPaneIsCollapsed', () => {
        const view = { scale: 1, offset: { x: 0, y: 0 } };
        const scan = { width: 1000, height: 600 };
        expect(paneCentre(view, { width: 0, height: 200 }, scan, 0.5)).toEqual({ x: 500, y: 300 });
        expect(paneCentre(view, { width: 200, height: 0 }, scan, 0.5)).toEqual({ x: 500, y: 300 });
    });

    it('happyPath_openedViewFocusesOnOpeningBoxWhenPaneIsShown', () => {
        const pane = { width: 400, height: 400 };
        const fit = fitView(pane, { width: 2000, height: 2000 });
        const opening = { x: 400, y: 600, width: 200, height: 200 };
        const opened = openedView(pane, opening, 0.5, fit);
        expect(opened.scale).toBe(4);
        expect(paneToScan(opened, { x: 200, y: 200 }, 0.5)).toEqual({ x: 500, y: 700 });
    });

    it('badPath_openedViewFallsBackToFitWhenOpeningIsNullOrPaneCollapsed', () => {
        const fit = { scale: 0.25, offset: { x: 10, y: 20 } };
        expect(openedView({ width: 400, height: 400 }, null, 0.5, fit)).toBe(fit);
        expect(openedView({ width: 0, height: 400 }, { x: 0, y: 0, width: 100, height: 100 }, 0.5, fit)).toBe(fit);
    });

    it('happyPath_zoomViewKeepsAnchorFixedAndClampsScale', () => {
        const fit = { scale: 1, offset: { x: 0, y: 0 } };
        const at = { x: 100, y: 50 };
        const zoomed = zoomView(fit, 2, at, fit);
        expect(zoomed).toEqual({ scale: 2, offset: { x: -100, y: -50 } });
        expect(paneToScan(zoomed, at, 1)).toEqual(paneToScan(fit, at, 1));

        const clampedLow = zoomView(zoomed, 0.1, at, fit);
        expect(clampedLow.scale).toBe(fit.scale);

        const clampedHigh = zoomView(fit, MAX_ZOOM * 4, at, fit);
        expect(clampedHigh.scale).toBe(fit.scale * MAX_ZOOM);
    });

    it('happyPath_centredViewCentresCameraWithAndWithoutAngle', () => {
        const pane = { width: 400, height: 200 };
        const fit = { scale: 0.5, offset: { x: 0, y: 0 } };

        const upright = centredView(pane, { centre: { x: 100, y: 50 }, scale: 1 }, 0.5, fit);
        expect(upright).toEqual({ scale: 2, offset: { x: 100, y: 50 } });
        expect('angle' in upright).toBe(false);

        const turned = centredView(pane, { centre: { x: 100, y: 50 }, scale: 1, angle: Math.PI / 2 }, 0.5, fit);
        expect(turned.angle).toBe(Math.PI / 2);
        const centre = paneToScan(turned, { x: 200, y: 100 }, 0.5);
        expect(centre.x).toBeCloseTo(100, 6);
        expect(centre.y).toBeCloseTo(50, 6);
    });

    it('happyPath_rotateViewTurnsAboutAnchorAndAccumulatesAngle', () => {
        const about = { x: 200, y: 150 };
        const initial = { scale: 2, offset: { x: 40, y: 30 } };
        const before = paneToScan(initial, about, 0.5);

        const once = rotateView(initial, Math.PI / 2, about);
        expect(once.angle).toBeCloseTo(Math.PI / 2, 6);
        const afterOnce = paneToScan(once, about, 0.5);
        expect(afterOnce.x).toBeCloseTo(before.x, 6);
        expect(afterOnce.y).toBeCloseTo(before.y, 6);

        const twice = rotateView(once, Math.PI / 2, about);
        expect(twice.angle).toBeCloseTo(Math.PI, 6);
        const afterTwice = paneToScan(twice, about, 0.5);
        expect(afterTwice.x).toBeCloseTo(before.x, 6);
        expect(afterTwice.y).toBeCloseTo(before.y, 6);
    });

    it('happyPath_resizedViewRefitsWhenFittedAndPreservesZoomWhenZoomed', () => {
        const image = { width: 400, height: 200 };
        const before = { width: 400, height: 200 };
        const after = { width: 600, height: 300 };
        const fitted = fitView(before, image);

        expect(resizedView(fitted, before, after, image)).toEqual(fitView(after, image));
        expect(resizedView(fitted, { width: 0, height: 200 }, after, image)).toEqual(fitView(after, image));
        expect(resizedView(fitted, { width: 400, height: 0 }, after, image)).toEqual(fitView(after, image));

        const turnedFitted = rotateView(fitted, Math.PI / 2, { x: before.width / 2, y: before.height / 2 });
        const resizedTurned = resizedView(turnedFitted, before, after, image);
        expect(resizedTurned).toEqual(rotateView(fitView(after, image), Math.PI / 2, { x: after.width / 2, y: after.height / 2 }));

        const zoomed = { scale: 2, offset: { x: -50, y: -25 } };
        expect(resizedView(zoomed, before, after, image)).toEqual(panView(zoomed, 100, 50));
    });

    it('happyPath_paneToScanAndScanToPaneRoundTripWithRotation', () => {
        const view = { scale: 1.5, offset: { x: 120, y: 80 }, angle: Math.PI / 3 };
        const pixel = { x: 320, y: 180 };
        const panePoint = scanToPane(view, pixel, 0.25);
        const roundTrip = paneToScan(view, panePoint, 0.25);
        expect(roundTrip.x).toBeCloseTo(pixel.x, 6);
        expect(roundTrip.y).toBeCloseTo(pixel.y, 6);
    });

    it('happyPath_hitPairReturnsNearestWithinHitRadius', () => {
        const view = { scale: 1, offset: { x: 0, y: 0 } };
        const far = { id: 'far', pixel: { x: 100, y: 100 } };
        const near = { id: 'near', pixel: { x: 105, y: 100 } };
        const mid = { id: 'mid', pixel: { x: 112, y: 100 } };
        expect(hitPair(view, [far, near, mid], { x: 106, y: 100 }, 1)).toEqual(near);
        expect(hitPair(view, [far], { x: 100 + PAIR_HIT_RADIUS, y: 100 }, 1)).toEqual(far);
    });

    it('badPath_hitPairReturnsNullWhenEmptyOrOutsideHitRadius', () => {
        const view = { scale: 1, offset: { x: 0, y: 0 } };
        expect(hitPair(view, [], { x: 0, y: 0 }, 1)).toBeNull();
        expect(hitPair(view, [{ id: 'p1', pixel: { x: 100, y: 100 } }], { x: 100 + PAIR_HIT_RADIUS + 1, y: 100 }, 1)).toBeNull();
    });
});
