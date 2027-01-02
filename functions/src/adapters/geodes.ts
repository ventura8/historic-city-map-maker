import { isSpotDataset, spotResolutionM, type UsgsDataset } from '@hcm/shared';

import { UpstreamError } from '../ports/errors.js';
import type { SpotScenes } from '../ports/spot-scenes.js';
import type { SceneRecord, SceneSearchPage, SceneSearchRequest } from '../ports/usgs-scenes.js';
import { at, list, readJson, send, stringAt, upstreamError, type Fetch } from './upstream-http.js';

/**
 * CNES's GEODES portal over its STAC search (M32, `docs/research/M32-spot.md` §2, which names the official page of each field):
 * `POST /api/stac/search`, anonymous, with `page` and `limit` (80 at most), `bbox`, and a `query` of documented operators. An item
 * without an id, a date, an outline or a data file is left out: nothing about it is guessed.
 *
 * Failures (`UpstreamError('geodes', …)`): 429 → `rateLimited`; 5xx, a timeout or the network → `unavailable`; an answer that is not a
 * feature list → `invalid`.
 */
const SERVICE = 'geodes';
const SEARCH_URL = 'https://geodes-portal.cnes.fr/api/stac/search';
/** The portal's own most items a page. */
export const GEODES_PAGE_SIZE = 80;

type Ring = readonly (readonly [number, number])[];

function vertex(pair: unknown): readonly (readonly [number, number])[] {
    const [lng, lat] = list(pair);
    return typeof lng === 'number' && typeof lat === 'number' ? [[lng, lat]] : [];
}

/** The outline of a `Polygon`, open (GeoJSON closes it). */
function outlineOf(item: unknown): Ring {
    const rings = stringAt(item, 'geometry', 'type') === 'Polygon' ? list(at(item, 'geometry', 'coordinates')) : [];
    return list(rings[0]).flatMap(vertex).slice(0, -1);
}

/** Whether the item offers its image as a file (`roles: ["data"]`), not only a preview. */
function hasData(item: unknown): boolean {
    const assets = at(item, 'assets');
    return Object.values(typeof assets === 'object' && assets !== null ? assets : {}).some((asset) =>
        list(at(asset, 'roles')).includes('data'),
    );
}

function numberOf(value: unknown): number | undefined {
    const found = typeof value === 'number' || typeof value === 'string' ? Number(value) : Number.NaN;
    return Number.isFinite(found) ? found : undefined;
}

/** SPOT 5's stereo camera (HRS) has its own swath, so its pixel is not read from its columns. */
function resolutionOf(item: unknown): { readonly resolutionM?: number } {
    const columns = numberOf(at(item, 'properties', 'nb_cols'));
    const stereo = stringAt(item, 'properties', 'instrument')?.startsWith('HRS') === true;
    const resolutionM = columns === undefined || stereo ? undefined : spotResolutionM(columns);
    return resolutionM === undefined ? {} : { resolutionM };
}

/** `start_datetime`'s day: `datetime` is the day CNES published the scene. */
function dayOf(item: unknown): string {
    return /^\d{4}-\d{2}-\d{2}/.exec(stringAt(item, 'properties', 'start_datetime') ?? '')?.[0] ?? '';
}

/** What the record says beside the scene's own facts; what it does not say stays unknown. */
function detailsOf(item: unknown, entityId: string): Pick<SceneRecord, 'displayId' | 'cloudCover' | 'metadata' | 'resolutionM'> {
    return {
        displayId: stringAt(item, 'properties', 'identifier') ?? entityId,
        cloudCover: numberOf(at(item, 'properties', 'eo:cloud_cover')) ?? null,
        metadata: { platform: stringAt(item, 'properties', 'platform') ?? '' },
        ...resolutionOf(item),
    };
}

/** The item's scene; none without its id, day, outline and a file to download. */
function recordOf(item: unknown): SceneRecord[] {
    const entityId = stringAt(item, 'properties', 'scene_id') ?? '';
    const acquisitionDate = dayOf(item);
    const footprint = outlineOf(item);
    const whole = [entityId !== '', acquisitionDate !== '', footprint.length >= 3, hasData(item)].every(Boolean);
    return whole ? [{ entityId, acquisitionDate, footprint, downloadAvailable: true, ...detailsOf(item, entityId) }] : [];
}

/** The date window in the portal's terms; an open end is left out. */
function windowOf({ from, to }: SceneSearchRequest): Readonly<Record<string, unknown>> {
    return {
        ...(from === undefined ? {} : { start_datetime: { gte: `${from}T00:00:00Z` } }),
        ...(to === undefined ? {} : { end_datetime: { lte: `${to}T23:59:59Z` } }),
    };
}

function bodyOf(request: SceneSearchRequest, page: number): string {
    const { west, south, east, north } = request.bounds;
    const clouds = request.maxCloud === undefined ? {} : { 'eo:cloud_cover': { lte: request.maxCloud } };
    return JSON.stringify({
        page,
        limit: GEODES_PAGE_SIZE,
        bbox: [west, south, east, north],
        query: { dataset: { in: [request.dataset] }, ...clouds, ...windowOf(request) },
        sortBy: [{ direction: 'asc', field: 'start_datetime' }],
    });
}

function pageOf(answer: unknown, page: number): SceneSearchPage {
    const features = at(answer, 'features');
    if (!Array.isArray(features)) {
        throw new UpstreamError(SERVICE, 'invalid');
    }
    const totalHits = numberOf(at(answer, 'context', 'matched')) ?? features.length;
    const records = features.flatMap(recordOf);
    return page * GEODES_PAGE_SIZE < totalHits && features.length > 0
        ? { records, totalHits, next: page * GEODES_PAGE_SIZE + 1 }
        : { records, totalHits };
}

/** {@link SpotScenes} over the portal. */
export function createGeodesScenes(options: { readonly fetch: Fetch }): SpotScenes {
    return {
        async search(request): Promise<SceneSearchPage> {
            if (!isSpotDataset(request.dataset as UsgsDataset)) {
                throw new UpstreamError(SERVICE, 'invalid');
            }
            const page = Math.floor(((request.startingNumber ?? 1) - 1) / GEODES_PAGE_SIZE) + 1;
            const response = await send(options.fetch, SERVICE, SEARCH_URL, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: bodyOf(request, page),
                ...(request.timeoutMs === undefined ? {} : { timeoutMs: request.timeoutMs }),
            });
            if (!response.ok) {
                throw upstreamError(SERVICE, response);
            }
            return pageOf(await readJson(response), page);
        },
    };
}
