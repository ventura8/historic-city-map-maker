/**
 * M32 (`docs/research/M32-spot.md`): CNES's SPOT scenes in the shared kit: their datasets, licence and credit, the size of a pixel, the
 * source that is off until the owner turns it on, and the key `setup.saveGeodes` takes.
 */
import { describe, expect, it } from 'vitest';

import {
    LAYER_LICENSES,
    SCENE_DATASETS,
    SENSOR_SPECS,
    SPOT_ATTRIBUTION,
    SPOT_DATASETS,
    SPOT_RIGHTS,
    USGS_DATASETS,
    isSpotDataset,
    layerRightsSchema,
    saveGeodesRequestSchema,
    spotResolutionM,
    validate,
} from '../../src/index.js';
import { DEFAULT_SOURCES, needsUsgsAccount, sourcesOf } from '../../src/schemas/sources.js';

describe('SPOT', () => {
    it('happyPath_everySpotDatasetIsAScenesDatasetAndNoneIsUsgsOwn', () => {
        expect(SCENE_DATASETS.filter(isSpotDataset)).toEqual([...SPOT_DATASETS]);
        expect(USGS_DATASETS.some(isSpotDataset)).toBe(false);
        expect(Object.values(SENSOR_SPECS).filter((spec) => isSpotDataset(spec.dataset))).toHaveLength(5);
    });

    it('happyPath_theLayerCarriesTheEtalabLicenceAndCnesCredit @S-A244-HAPPY-CREDIT', () => {
        expect(LAYER_LICENSES).toContain('etalab-2.0');
        expect(validate(layerRightsSchema, SPOT_RIGHTS).ok).toBe(true);
        expect(SPOT_RIGHTS).toMatchObject({ licence: 'etalab-2.0', author: 'CNES' });
        expect(SPOT_ATTRIBUTION).toContain("SPOT images acquired by CNES's Spot World Heritage Programme");
    });

    it.each([
        [3000, 20],
        [6000, 10],
        [12_000, 5],
        [24_000, 2.5],
        [7000, undefined],
    ])('happyPath_aSceneOf%iColumnsHasPixelsOf_%s', (columns, metres) => {
        expect(spotResolutionM(columns)).toBe(metres);
    });

    it('happyPath_theSourceIsOffUntilChosenAndNeedsNoUsgsAccount', () => {
        expect(DEFAULT_SOURCES.spot).toBe(false);
        expect(needsUsgsAccount(sourcesOf({ usgs: false, landsat: false, spot: true }))).toBe(false);
    });

    it.each(['short', 'has a space inside', 'x'.repeat(513), 'cheie-românească'])('badPath_aKeyThatIsNotWholeIsRefused_%#', (apiKey) => {
        expect(validate(saveGeodesRequestSchema, { apiKey }).ok).toBe(false);
        expect(validate(saveGeodesRequestSchema, { apiKey: ' e2e-geodes-key-ok ' })).toMatchObject({
            value: { apiKey: 'e2e-geodes-key-ok' },
        });
    });
});
