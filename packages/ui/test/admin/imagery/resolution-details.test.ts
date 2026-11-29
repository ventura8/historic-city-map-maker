/**
 * A version's native ground resolution (`packages/ui/src/admin/imagery/resolution-details.ts`): the measured size and zoom, the
 * warning with the Replace image link when the maximum zoom falls short, and a legacy version that was never measured.
 */
import { render } from 'lit';
import { describe, expect, it } from 'vitest';

import type { VersionViewPort } from '../../../src/admin/imagery/imagery-port.js';
import { resolutionDetails } from '../../../src/admin/imagery/resolution-details.js';
import { versionView } from './fixtures.js';

function shown(view: VersionViewPort): HTMLElement {
    const host = document.createElement('div');
    render(resolutionDetails('en', view), host);
    return host;
}

const MEASURED = { metresPerPixel: 1.68, crsMetresPerPixel: 2.38, width: 1024, height: 768 };

describe('resolutionDetails', () => {
    it('happyPath_theMeasuredPixelSizeDimensionsAndSupportedZoom', () => {
        const host = shown(versionView({ nativeResolution: MEASURED }));

        expect(host.querySelector('[data-resolution="measured"]')?.textContent).toContain('1.68 m/px · 1024 × 768 px · Supported zoom: 16');
        expect(host.querySelector('a')).toBeNull();
    });

    it('badPath_aMaximumZoomTwoLevelsShortWarnsAndLinksToReplace', () => {
        const host = shown(versionView({ nativeResolution: { ...MEASURED, crsMetresPerPixel: 0.5 } }));

        expect(host.querySelector('[data-resolution="short"]')?.textContent).toContain('The map hides detail');
        expect(host.querySelector('a')?.getAttribute('href')).toBe('#/imagery/replace/kh-4a-1966');
    });

    it('badPath_aVersionWithoutOutputIsNotCalledShort', () => {
        const host = shown(versionView({ nativeResolution: { ...MEASURED, crsMetresPerPixel: 0.5 }, output: null }));

        expect(host.querySelector('[data-resolution="measured"]')).not.toBeNull();
    });

    it('badPath_aLegacyVersionSaysItWasNotMeasuredAndLinksToReplace', () => {
        const host = shown(versionView({}));

        expect(host.querySelector('[data-resolution="missing"]')?.textContent).toContain('predates resolution measuring');
        expect(host.querySelector('a')?.getAttribute('href')).toBe('#/imagery/replace/kh-4a-1966');
    });
});
