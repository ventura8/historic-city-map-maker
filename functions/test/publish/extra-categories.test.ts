/**
 * Merged place extraCategories in the manifest: known extra categories reach the manifest, while unknown ones are
 * dropped without dropping the place.
 */
import type { Manifest } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import type { QueryResult } from '../../src/ports/documents.js';
import { assembleManifest, type Assembly, type CityContent } from '../../src/publish/assemble.js';
import { CITY_ID, categoryDoc, cityDoc, layerDoc, photoDoc, poiDoc } from './city.js';
import { TEST_CONFIG } from './fakes.js';

function result<T>(documents: readonly (readonly [string, T])[]): QueryResult<T> {
    return { documents: documents.map(([id, data]) => ({ id, path: `cities/${CITY_ID}/x/${id}`, data })), invalid: [] };
}

function content(overrides: Partial<CityContent> = {}): CityContent {
    return {
        cityId: CITY_ID,
        city: cityDoc(),
        layers: result([['flight-1940', layerDoc()]]),
        photos: result([['p1', photoDoc('p1')]]),
        poiCategories: result([['churches', categoryDoc()]]),
        pois: result([['enei', poiDoc()]]),
        stories: result([]),
        ...overrides,
    };
}

function manifestOf(assembly: Assembly): Manifest {
    if (!assembly.ok) {
        throw new Error(`refused: ${JSON.stringify(assembly.issues)}`);
    }
    return assembly.manifest;
}

describe('assembleManifest: merged place extraCategories', () => {
    it('happyPath_knownExtraCategoriesReachTheManifest', () => {
        const categories = result([
            ['churches', categoryDoc()],
            ['markets', categoryDoc({ label: { ro: 'Piețe', en: 'Markets' }, order: 2 })],
        ]);
        const pois = result([['p1', poiDoc({ extraCategories: ['markets'] })]]);
        const assembly = assembleManifest(content({ poiCategories: categories, pois }), TEST_CONFIG.errorEndpoint);
        const manifest = manifestOf(assembly);

        expect(assembly.skipped).toEqual([]);
        expect(manifest.pois?.[0]?.extraCategories).toEqual(['markets']);
    });

    it('badPath_unknownExtraCategoriesAreDroppedWithoutDroppingThePlace', () => {
        const pois = result([['p1', poiDoc({ extraCategories: ['missing-cat'] })]]);
        const assembly = assembleManifest(content({ pois }), TEST_CONFIG.errorEndpoint);
        const manifest = manifestOf(assembly);

        expect(assembly.skipped).toEqual([]);
        expect(manifest.pois?.map((poi) => [poi.id, poi.extraCategories])).toEqual([['p1', undefined]]);
    });
});
