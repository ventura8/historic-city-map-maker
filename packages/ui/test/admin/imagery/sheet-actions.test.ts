/**
 * M20 §24: a series' version page offers Fit sheet by sheet and Draw with each sheet's points (`src/admin/imagery/sheet-actions.ts`);
 * a frame, a series still processing or one with no scan offers neither.
 */
import { html, render } from 'lit';
import { describe, expect, it } from 'vitest';

import { sheetButtons, sheetsOffered } from '../../../src/admin/imagery/sheet-actions.js';
import { versionView } from './fixtures.js';

function shown(version: ReturnType<typeof versionView> | null): HTMLElement {
    const host = document.createElement('div');
    render(
        sheetButtons('en', version, (offered) => html`<button data-offered=${String(offered)}>draw</button>`),
        host,
    );
    return host;
}

describe('sheet actions on the version page', () => {
    it('happyPath_aParkedSeriesOffersFitSheetBySheetAndDraw @S-A240-HAPPY-PARKED-SHEETS', () => {
        const host = shown(versionView({ multiSheet: true, id: 'ar-1969', origin: 'archive', state: 'needs_gcps' }));

        expect(host.querySelector('a[data-action="fit-sheets"]')?.getAttribute('href')).toBe('#/georef/ar-1969/s0000');
        expect(host.querySelector('a')?.textContent).toBe('Fit sheet by sheet');
        expect(host.querySelector('button')?.getAttribute('data-offered')).toBe('true');
    });

    it('badPath_aFrameAProcessingSeriesOrOneWithoutAScanOffersNothing @S-A240-BAD-PARKED-SHEETS', () => {
        expect(sheetsOffered(versionView())).toBe(false);
        expect(sheetsOffered(versionView({ multiSheet: true, origin: 'archive', state: 'processing' }))).toBe(false);
        expect(sheetsOffered(versionView({ multiSheet: true, origin: 'archive', state: 'published', hasScan: false }))).toBe(false);
        expect(sheetsOffered(null)).toBe(false);
        expect(shown(null).children).toHaveLength(0);
    });
});
