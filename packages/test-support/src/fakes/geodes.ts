import { fixtureResponse, type FixtureName } from '../api-fixtures/index.js';
import { bodyField, route, type Route } from './routes.js';
import type { FailureMode, ServiceFake } from './service.js';

/**
 * CNES's GEODES portal (M32, `docs/research/M32-spot.md` §2): its STAC search, anonymous. A search of the SPOT 1-2-3 archive finds the
 * fixture's one scene over Bucharest (1991, panchromatic), any other dataset none. Only the server and the pipeline call it. `fail('geodes',
 * 'unavailable')` answers 503 and `'rateLimited'` 429.
 */

/** The CNES key a test pastes: a generated test value. */
export const GEODES_KEYS = { approved: 'e2e-geodes-key-ok' } as const;

const FAILURES: Readonly<Partial<Record<FailureMode, FixtureName>>> = {
    unavailable: 'geodes/error.unavailable',
    rateLimited: 'geodes/error.rate-limited',
};

/** The fake portal (stateless). */
export function createGeodesFake(): ServiceFake {
    const search: Route['answer'] = (request) => {
        const query = JSON.stringify(bodyField(request, 'query') ?? {});
        return fixtureResponse(query.includes('SWH_SPOT123_L1') ? 'geodes/search.spot' : 'geodes/search.none');
    };
    return {
        name: 'geodes',
        routes: [route('POST', 'https://geodes-portal.cnes.fr/api/stac/search', 'geodes.search', search)],
        failure: (mode) => {
            const name = FAILURES[mode];
            return name === undefined ? undefined : fixtureResponse(name);
        },
        scenarios: {},
        snapshot: () => ({}),
    };
}
