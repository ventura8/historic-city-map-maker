/** The camera of a scene: what the metadata says, else what the frame's id says (a real Argon frame was read as KH-4A: M9 §14). */
import { sceneExclusion, type BoundsRecord, type UsgsDataset } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { sceneFields, trueSensor } from '../../src/imagery/scene-record.js';
import { sceneRecord } from '../support/imagery-fakes.js';

const BOUNDS: BoundsRecord = { west: 25.9, south: 44.3, east: 26.3, north: 44.6 };

function sensorOf(dataset: UsgsDataset, entityId: string, metadata: Record<string, string> = {}): string | undefined {
    return sceneFields(sceneRecord(entityId, { metadata }), dataset, BOUNDS)?.sensor;
}

describe('the camera of a scene', () => {
    it.each([
        ['corona2', 'DS09065A089MC039', 'KH-5'],
        ['corona2', 'DS1105-1071DF075', 'KH-4B'],
        ['corona2', 'DS1035-1057DA023', 'KH-4A'],
        ['corona2', 'DS009048-049DF012', 'KH-4'],
        ['declassii', 'DZB00403000026H017001', 'KH-7'],
        ['declassii', 'DZB1214-500086L005001', 'KH-9-mapping'],
        ['declassiii', 'D3C1203-300415F006', 'KH-9-pan'],
    ] as const)('happyPath_%s_%s_isNamedByItsIdWhenTheMetadataSaysNothing @S-A11-HAPPY-CAMERA-FROM-ID', (dataset, entityId, sensor) => {
        expect(sensorOf(dataset, entityId)).toBe(sensor);
    });

    it('happyPath_theMetadataNamesArgonInWords @S-A11-HAPPY-CAMERA-FROM-ID', () => {
        expect(sensorOf('corona2', 'E1', { 'Camera Type': 'ARGON Mapping' })).toBe('KH-5');
        expect(sceneFields(sceneRecord('DS09065A089MC039'), 'corona2', BOUNDS)?.resolutionM).toBe(140);
    });

    it('badPath_theMetadataOutranksTheIdAndAnIdOfNoKnownFormKeepsTheDatasetsCamera @S-A11-BAD-CAMERA-UNKNOWN-ID', () => {
        expect(sensorOf('corona2', 'DS1105-1071DF075', { 'Camera Type': 'KH-4A' })).toBe('KH-4A');
        expect(sensorOf('corona2', 'XYZ001')).toBe('KH-4A');
        expect(sensorOf('declassii', 'XYZ001')).toBe('KH-9-mapping');
    });
});

describe('the camera of a stored scene', () => {
    it('happyPath_aSceneHarvestedBeforeTheIdRulesIsReadByItsId @S-A12-HAPPY-STALE-CAMERA', () => {
        expect(trueSensor({ dataset: 'corona2', entityId: 'DS09065A073MC043', sensor: 'KH-4A' })).toBe('KH-5');
        expect(trueSensor({ dataset: 'corona2', entityId: 'DS1103-1058DF027', sensor: 'KH-4A' })).toBe('KH-4B');
    });

    it('badPath_aNamedCameraOrAnIdOfNoKnownFormIsKept @S-A12-BAD-STALE-CAMERA-KEPT', () => {
        expect(trueSensor({ dataset: 'corona2', entityId: 'DS1035-1057DA023', sensor: 'KH-4B' })).toBe('KH-4B');
        expect(trueSensor({ dataset: 'corona2', entityId: 'XYZ001', sensor: 'KH-4A' })).toBe('KH-4A');
        // Admin sweep 2026-11-14: an Argon frame's id (mission 9xxxA, `MC`) is Argon whatever the record or the metadata says.
        expect(trueSensor({ dataset: 'corona2', entityId: 'DS09065A073MC043', sensor: 'KH-4B' })).toBe('KH-5');
        expect(sensorOf('corona2', 'DS09059A041MC015', { 'Camera Type': 'KH-4A' })).toBe('KH-5');
    });
});

// EarthExplorer, dataset 5e839febdccb64b3, scene/metadata/full/{dataset}/{entityId}/.
// NW, NE, SE, SW in decimal degrees, then the independently clipped fraction of BOUNDS.
const BUCHAREST_FRAMES = [
    ['DS1011-1025DF084', [44.283, 23.983, 44.816, 27.416, 44.65, 27.5, 44.116, 24], 0.53526, null],
    ['DS1011-1025DF085', [44.133, 24.033, 44.65, 27.45, 44.483, 27.533, 43.966, 24.05], 0.48581, null],
    ['DS1111-1020AF035', [45.963, 23.947, 43.882, 26.923, 43.748, 26.645, 45.751, 23.762], 0.52497, null],
    ['DS1026-2088DF094', [43.833, 22.95, 44.616, 26.15, 44.466, 26.266, 43.666, 22.983], 0.4521, null],
    ['DS09065A073MC043', [44.015, 22.639, 49.177, 27.466, 46.211, 33.366, 41.297, 28.276], 1, 'coarse'],
    ['DS09065A073MC038', [51.435, 31.03, 56.196, 37.665, 52.691, 43.76, 48.271, 37.004], 0, 'coarse'],
] as const;

const FIELDS = [
    'NW Cormer Lat dec',
    'NW Corner Long dec',
    'NE Corner Lat dec',
    'NE Corner Long dec',
    'SE Corner Lat dec',
    'SE Corner Long dec',
    'SW Corner Lat dec',
    'SW Corner Long dec',
];

it.each(BUCHAREST_FRAMES)('clips the USGS metadata corners of %s', (id, coordinates, coverage, reason) => {
    const metadata = Object.fromEntries(FIELDS.map((name, index) => [name, String(coordinates[index])]));
    const fields = sceneFields(sceneRecord(id, { metadata }), 'corona2', BOUNDS);
    expect(fields?.coverage).toBeCloseTo(coverage, 4);
    expect(fields && sceneExclusion(fields, id)).toBe(reason);
});
