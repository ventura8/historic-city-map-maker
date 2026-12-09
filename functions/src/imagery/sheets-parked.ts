import {
    FIRESTORE_PATHS,
    MAX_GCPS,
    RASTER_PATHS,
    MIN_GCPS,
    enabledGcps,
    jobDocSchema,
    layerVersionDocSchema,
    versionSheetDocSchema,
    type CallableResponse,
    type Gcp,
    type LayerVersionDoc,
    type VersionSheetDoc,
} from '@hcm/shared';

import { ApiError } from '../api/api-error.js';
import { omit } from '../api/objects.js';
import { UpstreamError } from '../ports/errors.js';
import type { Ports } from '../ports/index.js';
import { stampOf } from './records.js';
import { attemptForPoints, refitted, requireWaiting } from './save-gcps.js';
import { layoutSheets, partsPath, sheetsOf, type ListedSheet } from './sheet-boxes.js';

/**
 * M20 §24 (`docs/research/M20-import-local.md`): `imagery.applySheets` on a series parked for points (the 1969 atlas). The first call
 * lists its sheets from its parts record (no render needed); a later one joins every kept sheet's own pairs into the version's points
 * (a thin-plate spline, at most `MAX_GCPS`) and resumes the waiting job at `place` with `params.sheetsFrom`, so its warp places each
 * sheet through its own pairs and leaves the excluded ones out.
 */
export type ParkedDeps = Pick<Ports, 'documents' | 'clock' | 'log' | 'blobs'>;

type Response = CallableResponse<'imagery.applySheets'>;

export interface Parked {
    readonly cityId: string;
    readonly versionId: string;
    readonly version: LayerVersionDoc & { readonly scan: NonNullable<LayerVersionDoc['scan']> };
    readonly sheets: readonly { readonly id: string; readonly data: VersionSheetDoc }[];
    readonly by: string;
}

async function readParts(deps: ParkedDeps, path: string): Promise<Uint8Array | undefined> {
    try {
        return await deps.blobs.read('private', path);
    } catch (error) {
        if (error instanceof UpstreamError && error.failure === 'notFound') {
            return undefined;
        }
        throw error;
    }
}

/** The sheets of one record, else undefined when it is missing or cannot be read (logged with its path, so the worker rebuilds it). */
async function readable(
    deps: ParkedDeps,
    parked: Parked,
    path: string,
    list: (bytes: Uint8Array) => ListedSheet[],
): Promise<ListedSheet[] | undefined> {
    const bytes = await readParts(deps, path);
    if (bytes === undefined) {
        return undefined;
    }
    try {
        return list(bytes);
    } catch (error) {
        if (!(error instanceof ApiError)) {
            throw error;
        }
        deps.log.warn('sheet record unreadable, rebuilt from the series', { cityId: parked.cityId, versionId: parked.versionId, path });
        return undefined;
    }
}

async function sourceSheets(deps: ParkedDeps, parked: Parked): Promise<ListedSheet[] | undefined> {
    const scan = parked.version.scan;
    const version = partsPath(parked.cityId, parked.version, parked.versionId);
    const work = RASTER_PATHS.work(parked.cityId, parked.version.jobId, 'stitched.tif.parts.json');
    const layout = RASTER_PATHS.version(parked.cityId, parked.version.layerId, parked.versionId, 'layout.json');
    const parts = (bytes: Uint8Array) => sheetsOf(bytes, scan);
    return (
        (await readable(deps, parked, version, parts)) ??
        (await readable(deps, parked, work, parts)) ??
        (await readable(deps, parked, layout, (bytes) => layoutSheets(bytes, scan)))
    );
}

async function queueSheetRecovery(deps: ParkedDeps, parked: Parked): Promise<Response> {
    if (parked.version.help?.stitched === undefined) {
        throw new ApiError('apiError.imagery.notSeries');
    }
    const path = FIRESTORE_PATHS.job(parked.cityId, parked.version.jobId);
    await deps.documents.transaction(async (transaction) => {
        const job = await transaction.get(path, jobDocSchema);
        if (job?.type !== 'archive-series' || job.status !== 'awaiting_gcps') {
            throw new ApiError('apiError.imagery.versionState');
        }
        await transaction.set(path, jobDocSchema, {
            ...omit(job, ['waitReason', 'error']),
            ...attemptForPoints(job),
            status: 'queued',
            params: { ...job.params, listSheets: true },
            steps: { ...job.steps, place: { status: 'pending' } },
            ...stampOf(parked.by, deps.clock.now()),
        });
    });
    deps.log.info('queued sheet recovery from local archive', { cityId: parked.cityId, versionId: parked.versionId });
    return { jobId: parked.version.jobId, versionId: parked.versionId };
}

/** The first call: one sheet document a part of the record. */
export async function listSheets(deps: ParkedDeps, parked: Parked): Promise<Response | undefined> {
    const listed = await sourceSheets(deps, parked);
    if (listed === undefined) {
        return parked.version.state === 'needs_gcps' ? queueSheetRecovery(deps, parked) : undefined;
    }
    const stamp = stampOf(parked.by, deps.clock.now());
    for (const sheet of listed) {
        const doc: VersionSheetDoc = { index: sheet.index, name: sheet.name, box: sheet.box, ...stamp };
        const path = FIRESTORE_PATHS.versionSheet(parked.cityId, parked.versionId, sheet.id);
        await deps.documents.transaction(async (transaction) => {
            if ((await transaction.get(path, versionSheetDocSchema)) === undefined) {
                await transaction.create(path, versionSheetDocSchema, doc);
            }
        });
    }
    deps.log.info('series sheets listed', { cityId: parked.cityId, versionId: parked.versionId, sheets: listed.length });
    return { jobId: parked.version.jobId, versionId: parked.versionId, listed: listed.length };
}

/** Every kept sheet's enabled pairs, renamed by their sheet so their ids stay unique, at most `MAX_GCPS`. */
export function joinedPairs(sheets: Parked['sheets']): Gcp[] {
    const kept = sheets.filter((sheet) => sheet.data.excluded !== true);
    const pairs = kept.flatMap((sheet) =>
        (sheet.data.georef?.gcps ?? []).filter((gcp) => gcp.enabled).map((gcp) => ({ ...gcp, id: `${sheet.id}-${gcp.id}`.slice(0, 40) })),
    );
    return pairs.slice(0, MAX_GCPS);
}

/** A later call: the joined pairs become the version's points and its job goes on from `place`, reading its own sheets. */
export async function resumeSheets(deps: ParkedDeps, parked: Parked): Promise<Response> {
    if (parked.sheets.every((sheet) => sheet.data.excluded === true)) {
        throw new ApiError('apiError.imagery.allSheetsExcluded');
    }
    const gcps = joinedPairs(parked.sheets);
    if (enabledGcps(gcps) < MIN_GCPS.tps) {
        throw new ApiError('apiError.imagery.tooFewGcps', { min: String(MIN_GCPS.tps) });
    }
    const georef = refitted({ transform: 'tps', gcps });
    const stamp = stampOf(parked.by, deps.clock.now());
    const versionPath = FIRESTORE_PATHS.layerVersion(parked.cityId, parked.versionId);
    const jobPath = FIRESTORE_PATHS.job(parked.cityId, parked.versionId);
    await deps.documents.transaction(async (transaction) => {
        const [version, job] = requireWaiting(
            await transaction.get(versionPath, layerVersionDocSchema),
            await transaction.get(jobPath, jobDocSchema),
        );
        await transaction.set(versionPath, layerVersionDocSchema, { ...omit(version, ['error']), state: 'processing', georef, ...stamp });
        await transaction.set(jobPath, jobDocSchema, {
            ...omit(job, ['waitReason', 'error', 'placingPoints']),
            ...attemptForPoints(job),
            status: 'queued',
            params: { ...job.params, sheetsFrom: parked.versionId },
            steps: { ...job.steps, place: { status: 'pending' as const } },
            ...stamp,
        });
    });
    deps.log.info('parked series resumed with its sheets', { cityId: parked.cityId, versionId: parked.versionId, pairs: gcps.length });
    return { jobId: parked.version.jobId, versionId: parked.versionId };
}
