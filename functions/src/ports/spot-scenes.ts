import type { SceneSearchPage, SceneSearchRequest } from './usgs-scenes.js';

/**
 * M32 (`docs/research/M32-spot.md` §2): the SPOT scenes of CNES's GEODES portal over an area, page by page, in the same shape as
 * `UsgsScenes.search`, so the harvest stores them the same way. Searching needs no account. Failures are `UpstreamError('geodes', …)`.
 * Adapter: `functions/src/adapters/geodes.ts`.
 */
export interface SpotScenes {
    search(request: SceneSearchRequest): Promise<SceneSearchPage>;
}
