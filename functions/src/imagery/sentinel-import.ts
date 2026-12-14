import { FIRESTORE_PATHS, cityDocSchema, jobDocSchema, layerDocSchema, type CallableRequest, type CallableResponse } from '@hcm/shared';

import { ApiError } from '../api/api-error.js';
import { defineCallable, type CallableDeps } from '../api/callable.js';
import type { Ports } from '../ports/index.js';
import { refuseNewRasterJob } from './limits.js';
import { IMAGERY_WRITER, requireCity } from './records.js';
import { createWork } from './versions.js';

type Deps = Pick<Ports, 'documents' | 'clock' | 'log'>;
type Request = CallableRequest<'imagery.sentinelImport'>;

const SOURCE_LABEL = 'Copernicus Sentinel-2 (ESA)';

async function existingLayer(deps: Deps, { cityId, year }: Request) {
    const layers = await deps.documents.query(FIRESTORE_PATHS.layers(cityId), layerDocSchema, { where: [['year', '==', year]] });
    return layers.documents.find(
        ({ id, data }) => id.startsWith(`sentinel-2-${String(year)}-`) || data.rights?.source?.label === SOURCE_LABEL,
    );
}

function requireAvailableYear(year: number, now: Date): void {
    if (year < 2015 || year > now.getUTCFullYear()) {
        throw new ApiError('apiError.invalidRequest', undefined, [{ path: 'year', code: 'validation.value' }]);
    }
}

export async function startSentinel(
    deps: Deps,
    { cityId, year }: Request,
    createdBy: string,
): Promise<CallableResponse<'imagery.sentinelImport'>> {
    const now = deps.clock.now();
    requireAvailableYear(year, now);
    const jobId = `sentinel-2-${String(year)}`;
    const path = FIRESTORE_PATHS.job(cityId, jobId);
    const result = { jobId, versionId: jobId, layerId: jobId };
    const existing = await deps.documents.get(path, jobDocSchema);
    if (existing) {
        return { ...result, layerId: existing.layerId ?? jobId };
    }
    const layer = await existingLayer(deps, { cityId, year });
    if (layer !== undefined) {
        throw new ApiError('apiError.imagery.alreadyImported', { layer: layer.data.label.ro });
    }
    const placement = await refuseNewRasterJob(deps.documents, now, cityId);
    await deps.documents.transaction(async (transaction) => {
        await requireCity(transaction, cityId);
        if (await transaction.get(path, jobDocSchema)) {
            return;
        }
        const label = `Sentinel-2, ${String(year)}`;
        const work = { cityId, jobId, layerId: jobId, type: 'sentinel-import' as const, params: { year }, createdBy, now, ...placement };
        await createWork(transaction, work, {
            origin: 'sentinel',
            year,
            label: { ro: label, en: label },
            rights: { year: String(year), state: 'clear', licence: 'CC-BY-4.0', sourceLabel: SOURCE_LABEL },
        });
    });
    return result;
}

const AUTUMN_SKIPS = new Set(['apiError.imagery.alreadyImported', 'apiError.imagery.dailyLimit', 'apiError.guardPaused']);

async function requestAutumnYear(deps: Deps, cityId: string, year: number): Promise<void> {
    try {
        await startSentinel(deps, { cityId, year }, IMAGERY_WRITER);
    } catch (error) {
        if (!(error instanceof ApiError) || !AUTUMN_SKIPS.has(error.code)) {
            throw error;
        }
        deps.log.info('sentinel summer import skipped', { cityId, year, reason: error.code });
    }
}

const AUTUMN_HEMISPHERE = new Map([
    [2, 'south'],
    [3, 'south'],
    [4, 'south'],
    [8, 'north'],
    [9, 'north'],
    [10, 'north'],
]);

export async function autumnSentinel(deps: Deps, cityId: string, now: Date): Promise<void> {
    const autumn = AUTUMN_HEMISPHERE.get(now.getUTCMonth());
    if (autumn === undefined) {
        return;
    }
    const city = await deps.documents.get(FIRESTORE_PATHS.city(cityId), cityDocSchema);
    if (city === undefined) {
        return;
    }
    const hemisphere = city.bounds.south + city.bounds.north >= 0 ? 'north' : 'south';
    if (hemisphere === autumn) {
        await requestAutumnYear(deps, cityId, now.getUTCFullYear());
    }
}

export function sentinelImportFunction(getDeps: () => Deps & CallableDeps) {
    return defineCallable('imagery.sentinelImport', (deps, caller, request) => startSentinel(deps, request, caller.uid), getDeps);
}
