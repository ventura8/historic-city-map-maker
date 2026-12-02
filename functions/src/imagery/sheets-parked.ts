import {
    FIRESTORE_PATHS,
    MAX_GCPS,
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
import { partsPath, sheetsOf } from './sheet-boxes.js';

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

async function partsOf(deps: ParkedDeps, parked: Parked): Promise<Uint8Array> {
    try {
        return await deps.blobs.read('private', partsPath(parked.cityId, parked.version, parked.versionId));
    } catch (error) {
        if (error instanceof UpstreamError) {
            throw new ApiError('apiError.imagery.notSeries');
        }
        throw error;
    }
}

/** The first call: one sheet document a part of the record. */
async function listSheets(deps: ParkedDeps, parked: Parked): Promise<Response> {
    const listed = sheetsOf(await partsOf(deps, parked), parked.version.scan);
    const stamp = stampOf(parked.by, deps.clock.now());
    for (const sheet of listed) {
        const doc: VersionSheetDoc = { index: sheet.index, name: sheet.name, box: sheet.box, ...stamp };
        await deps.documents.set(FIRESTORE_PATHS.versionSheet(parked.cityId, parked.versionId, sheet.id), versionSheetDocSchema, doc);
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
async function resumeSheets(deps: ParkedDeps, parked: Parked): Promise<Response> {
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

/** `imagery.applySheets` on a series parked for points. */
export function applyParked(deps: ParkedDeps, parked: Parked): Promise<Response> {
    return parked.sheets.length === 0 ? listSheets(deps, parked) : resumeSheets(deps, parked);
}
