/**
 * M32 (`docs/research/M32-spot.md` §4): what a SPOT scene of CNES does differently from a USGS one: which datasets a harvest may
 * search (CNES's need no account to search, so they work with no USGS account too), its own errors, and its import, which needs the
 * owner's key and runs only in the cloud (the key never reaches a local computer).
 */
import {
    SPOT_DATASETS,
    SPOT_SEARCH_MAX_CLOUD,
    USGS_DATASETS,
    isSpotDataset,
    type ApiErrorCode,
    type CityDoc,
    type JobDoc,
    type UsgsDataset,
} from '@hcm/shared';
import { needsUsgsAccount, sourcesOf } from '@hcm/shared/sources';

import { ApiError } from '../api/api-error.js';
import { UpstreamError } from '../ports/errors.js';
import type { Ports } from '../ports/index.js';
import { usgsRecord } from './records.js';
import { usgsSearchable } from './usgs-session.js';

/** The code a failed request to CNES's portal is answered with. */
export function spotErrorCode(error: unknown): ApiErrorCode | undefined {
    if (!(error instanceof UpstreamError) || error.service !== 'geodes') {
        return undefined;
    }
    return error.failure === 'rateLimited' ? 'apiError.rateLimited' : 'apiError.geodes.unavailable';
}

/** What a SPOT search asks beside its window: no scene more than `SPOT_SEARCH_MAX_CLOUD` percent cloudy. */
export const SPOT_SEARCH = { maxCloud: SPOT_SEARCH_MAX_CLOUD } as const;

/**
 * The datasets a harvest of `city` may search: USGS's while its account answers, and CNES's while SPOT is one of the city's sources.
 * A city that chose SPOT and no USGS source searches SPOT alone. Empty: nothing can be searched.
 */
export async function searchableDatasets(setup: Ports['setup'], city: Pick<CityDoc, 'sources'>): Promise<readonly UsgsDataset[]> {
    const sources = sourcesOf(city.sources);
    const usgs = usgsSearchable(await usgsRecord(setup)) && (!sources.spot || needsUsgsAccount(sources));
    return [...(usgs ? USGS_DATASETS : []), ...(sources.spot ? SPOT_DATASETS : [])];
}

/** `apiError.geodes.notConfigured` until the owner pasted the key an import downloads with. */
export async function requireGeodesKey(secrets: Ports['secrets']): Promise<void> {
    if ((await secrets.read('geodes-api-key')) === undefined) {
        throw new ApiError('apiError.geodes.notConfigured');
    }
}

/** True for the import of a SPOT scene: the one job that downloads with the owner's CNES key. */
export function isSpotImport(job: Pick<JobDoc, 'type' | 'params'>): boolean {
    return job.type === 'usgs-import' && isSpotDataset(job.params['dataset'] as UsgsDataset);
}
