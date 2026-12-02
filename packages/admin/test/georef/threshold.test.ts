// The error a version's fit is held to (the owner, 2026-11-28): 15 m for frames, up to 40 m for a hand-drawn plan
// (S-A16-HAPPY-GEOREF-DRAWN-THRESHOLD, S-A16-BAD-GEOREF-FRAME-THRESHOLD).
import { imagerySettingsOf, type LayerVersionDoc } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { versionThresholdM } from '../../src/georef/fit-view.js';

const SETTINGS = imagerySettingsOf(undefined);

function doc(fields: Partial<LayerVersionDoc>): LayerVersionDoc {
    return { origin: 'usgs', ...fields } as LayerVersionDoc;
}

describe('versionThresholdM', () => {
    it('happyPath_aHandDrawnPlanIsHeldTo40mOrItsPaperScale @S-A16-HAPPY-GEOREF-DRAWN-THRESHOLD', () => {
        expect(versionThresholdM(SETTINGS, doc({ origin: 'upload', source: { kind: 'upload' } as LayerVersionDoc['source'] }))).toBe(40);
        expect(versionThresholdM(SETTINGS, doc({ origin: 'crop', source: { kind: 'upload' } as LayerVersionDoc['source'] }))).toBe(40);
        expect(versionThresholdM(SETTINGS, doc({ origin: 'archive' }))).toBe(40);
        // 1 mm of a 1:25 000 sheet: 25 m.
        const archive = { scaleDenominator: 25_000 } as LayerVersionDoc['archive'];
        expect(versionThresholdM(SETTINGS, doc({ origin: 'archive', archive }))).toBe(25);
    });

    it('badPath_aFrameOrNoVersionKeepsTheCityThreshold @S-A16-BAD-GEOREF-FRAME-THRESHOLD', () => {
        expect(versionThresholdM(SETTINGS, doc({ origin: 'usgs' }))).toBe(SETTINGS.rmseThresholdM);
        expect(versionThresholdM(SETTINGS, null)).toBe(SETTINGS.rmseThresholdM);
        expect(versionThresholdM({ ...SETTINGS, rmseThresholdM: 50 }, doc({ origin: 'archive' }))).toBe(50);
    });
});
