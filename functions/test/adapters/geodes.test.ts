/**
 * CNES's GEODES search (`functions/src/adapters/geodes.ts`, `docs/research/M32-spot.md` §2) against a fake `fetch`: what is asked, how an
 * item in the documented shape is read, what is left out, the pages, and each failure.
 */
import { fixtureBody, fixtureResponse } from '@hcm/test-support/api-fixtures';
import { createFakeFetch, jsonResponse, route, routeTable, type RouteAnswer } from '@hcm/test-support/fakes';
import { describe, expect, it } from 'vitest';

import { createGeodesScenes } from '../../src/adapters/geodes.js';

const URL = 'https://geodes-portal.cnes.fr/api/stac/search';
const REQUEST = { dataset: 'SWH_SPOT123_L1', bounds: { west: 25.9, south: 44.3, east: 26.3, north: 44.6 }, maxResults: 100 };

interface Item {
    readonly properties: Record<string, unknown>;
    readonly geometry: unknown;
    readonly assets: unknown;
}

function portal(answer: RouteAnswer) {
    const upstream = createFakeFetch(routeTable([route('POST', URL, 'geodes.search', answer)]));
    return { upstream, spot: createGeodesScenes({ fetch: upstream.fetch }) };
}

function item(change: (found: Item) => unknown = (found) => found): unknown {
    const { features } = fixtureBody('geodes/search.spot') as { features: [Item] };
    return change(structuredClone(features[0]));
}

function items(features: readonly unknown[], matched = features.length): RouteAnswer {
    return () => jsonResponse({ type: 'FeatureCollection', features, context: { matched, returned: features.length } });
}

describe('GEODES search', () => {
    it('happyPath_aSceneIsReadFromItsDocumentedFields @S-A244-HAPPY-SEARCH', async () => {
        const { upstream, spot } = portal(() => fixtureResponse('geodes/search.spot'));

        const page = await spot.search({ ...REQUEST, maxCloud: 40, from: '1986-01-01', to: '1999-12-31', timeoutMs: 5000 });

        expect(page).toEqual({
            totalHits: 1,
            records: [
                {
                    entityId: '20942599107140921302P',
                    displayId: '094-259_S2_094-259-0_1991-07-14-09-21-30_HRV-2_P_DT_AB',
                    acquisitionDate: '1991-07-14',
                    footprint: [
                        [25.75, 44.75],
                        [26.55, 44.63],
                        [26.4, 44.08],
                        [25.6, 44.2],
                    ],
                    cloudCover: 4,
                    downloadAvailable: true,
                    metadata: { platform: 'SPOT2' },
                    resolutionM: 10,
                },
            ],
        });
        expect(JSON.parse(String(upstream.calls[0]?.body))).toEqual({
            page: 1,
            limit: 80,
            bbox: [25.9, 44.3, 26.3, 44.6],
            query: {
                dataset: { in: ['SWH_SPOT123_L1'] },
                'eo:cloud_cover': { lte: 40 },
                start_datetime: { gte: '1986-01-01T00:00:00Z' },
                end_datetime: { lte: '1999-12-31T23:59:59Z' },
            },
            sortBy: [{ direction: 'asc', field: 'start_datetime' }],
        });
        expect(upstream.calls[0]?.headers).not.toHaveProperty('x-api-key');
    });

    it('happyPath_theNextPageStartsAfterEightyScenesAndTheLastHasNone', async () => {
        const { upstream, spot } = portal(items([item()], 81));

        expect((await spot.search(REQUEST)).next).toBe(81);
        expect((await spot.search({ ...REQUEST, startingNumber: 81 })).next).toBeUndefined();
        expect((JSON.parse(String(upstream.calls[1]?.body)) as { page: number }).page).toBe(2);
    });

    it.each([
        ['no scene id', (found: Item) => ({ ...found, properties: { ...found.properties, scene_id: undefined } })],
        ['no acquisition date', (found: Item) => ({ ...found, properties: { ...found.properties, start_datetime: undefined } })],
        ['no outline', (found: Item) => ({ ...found, geometry: { type: 'Point', coordinates: [26, 44] } })],
        ['an outline of no numbers', (found: Item) => ({ ...found, geometry: { type: 'Polygon', coordinates: [[['a', 'b']]] } })],
        ['only a preview', (found: Item) => ({ ...found, assets: { quicklook: { roles: ['overview'] } } })],
        ['no files', (found: Item) => ({ ...found, assets: null })],
    ])('badPath_anItemWith_%s_isLeftOut', async (_label, change) => {
        const { spot } = portal(items([item(change)]));

        expect((await spot.search(REQUEST)).records).toEqual([]);
    });

    it('happyPath_whatTheRecordDoesNotSayStaysUnknown', async () => {
        const bare = item((found) => ({
            ...found,
            properties: { scene_id: 'S1', start_datetime: '1991-07-14T09:21:30Z', instrument: 'HRS1', nb_cols: '12000' },
        }));
        const { spot } = portal(() => jsonResponse({ features: [bare] }));

        const page = await spot.search(REQUEST);

        expect(page.totalHits).toBe(1);
        expect(page.records[0]).toMatchObject({ displayId: 'S1', cloudCover: null, metadata: { platform: '' } });
        expect(page.records[0]).not.toHaveProperty('resolutionM');
    });

    it.each([
        ['rateLimited', () => fixtureResponse('geodes/error.rate-limited')],
        ['unavailable', () => fixtureResponse('geodes/error.unavailable')],
        ['invalid', () => jsonResponse({ detail: 'no features' })],
    ] as const)('badPath_theFailureIs_%s @S-A244-BAD-SEARCH', async (failure, answer) => {
        await expect(portal(answer).spot.search(REQUEST)).rejects.toMatchObject({ service: 'geodes', failure });
    });

    it('badPath_aDatasetThatIsNotSpotIsNeverAsked', async () => {
        const { upstream, spot } = portal(items([]));

        await expect(spot.search({ ...REQUEST, dataset: 'corona2' })).rejects.toMatchObject({ failure: 'invalid' });
        expect(upstream.calls).toEqual([]);
    });
});
