import '../global-options.js';

import {
    FINISHED_JOB_STATUSES,
    FIRESTORE_PATHS,
    JOB_MAX_ATTEMPTS,
    MIN_GCPS,
    fitTransform,
    jobDocSchema,
    layerDocSchema,
    layerVersionDocSchema,
    type CallableRequest,
    type CallableResponse,
    type FitRefusal,
    type Gcp,
    type Georef,
    type JobDoc,
    type JobStatus,
    type LayerVersionDoc,
    waitsForTiles,
} from '@hcm/shared';

import type { VerifiedCaller } from '../api/access.js';
import { ApiError } from '../api/api-error.js';
import { defineCallable, type CallableDeps } from '../api/callable.js';
import { omit } from '../api/objects.js';
import type { DocumentTransaction } from '../ports/documents.js';
import { gcpsInside } from './geometry.js';
import { pickDefined, requireCity, requireVersion, stampOf } from './records.js';
import { startRegeoref, type Regeoref, type RegeorefDeps } from './regeoref.js';

/**
 * `imagery.saveGcps` (admin; `docs/research/M3-interfaces.md` §4.1, §6; S-A16-*, S-P02-*): the georeferencer's points,
 * refitted server-side with the same mathematics the page used (`fitTransform`), each pair on the scan and in the city.
 * A version waiting for points (`needs_gcps`) continues its own job from `georef`, with a run of its own even when the runs before
 * used up `JOB_MAX_ATTEMPTS` (an archive series from `place`, S-P20-HAPPY-OWNER-PAIRS) (S-A16-HAPPY-POINTS-AFTER-ATTEMPTS: Locate again spends them, and the points were accepted and then
 * failed the job for good); the layer's current version or one awaiting approval gets a new `regeoref` job and version, and the
 * layer keeps its tiles until that one is published.
 */
export type SaveGcpsDeps = RegeorefDeps;

type Request = CallableRequest<'imagery.saveGcps'>;
type Response = CallableResponse<'imagery.saveGcps'>;

/** The states a version is georeferenced again from (besides `needs_gcps`, which continues its own job). */
const REGEOREF_FROM: ReadonlySet<LayerVersionDoc['state']> = new Set<LayerVersionDoc['state']>(['published', 'awaiting_approval']);

function requireScan(version: LayerVersionDoc): NonNullable<LayerVersionDoc['scan']> {
    if (version.scan === undefined) {
        throw new ApiError('apiError.imagery.noScan');
    }
    return version.scan;
}

/** The pairs with the residuals of the fitted transform (an enabled pair that alone fixes it has none). */
function withResiduals(gcps: readonly Gcp[], residuals: ReadonlyMap<string, number>): Gcp[] {
    return gcps.map((gcp) => {
        const residualM = residuals.get(gcp.id);
        return residualM === undefined ? omit(gcp, ['residualM']) : { ...gcp, residualM };
    });
}

/** The code of each refusal of `fitTransform` (the request schema already counts the enabled pairs, as the page does). */
type Points = Pick<Request, 'transform' | 'gcps'>;

const REFUSALS: Readonly<Record<FitRefusal, (request: Points) => ApiError>> = {
    'too-few': (request) => new ApiError('apiError.imagery.tooFewGcps', { min: String(MIN_GCPS[request.transform]) }),
    degenerate: () => new ApiError('apiError.imagery.degenerateGcps'),
};

/** The points refitted: the transform's errors and every pair's residual, or the refusal the page also shows (also M20 §24's sheets). */
export function refitted(request: Points): Georef {
    const fit = fitTransform(request.transform, request.gcps);
    if (!fit.ok) {
        throw REFUSALS[fit.reason](request);
    }
    const checkpoint = fit.checkpointRmseM === null ? {} : { checkpointRmseM: fit.checkpointRmseM };
    // M9 (docs/research/M9-calibration.md §11): the policy tells checks held out of the fit from the pairs against each other.
    const kind = fit.checkpointKind === null ? {} : { checkpointKind: fit.checkpointKind };
    const gcps = withResiduals(request.gcps, fit.residuals);
    return {
        method: 'gcps',
        transform: request.transform,
        gcps,
        fitRmseM: fit.fitRmseM,
        ...checkpoint,
        checkpointCount: fit.checkpointCount,
        ...kind,
    };
}

interface Resume {
    readonly request: Request;
    readonly georef: Georef;
    readonly by: string;
    readonly now: Date;
}

/**
 * The version waiting for points and its job waiting with it, else `apiError.imagery.versionState`. An archive series whose tiles
 * wait (`layout-check`, `docs/research/M20-import-local.md` §19.11) takes no points: its scan is the doubtful low-resolution preview,
 * and points on it would place a mosaic nobody checked (`apiError.imagery.layoutWaits`; the tile-import wizard answers it first).
 */
export function requireWaiting(version: LayerVersionDoc | undefined, job: JobDoc | undefined): readonly [LayerVersionDoc, JobDoc] {
    if (version?.state !== 'needs_gcps' || job?.status !== 'awaiting_gcps') {
        throw new ApiError('apiError.imagery.versionState');
    }
    refuseWaitingTiles(version);
    return [version, job];
}

/** `apiError.imagery.layoutWaits` for a series whose tiles wait for the owner (`help.reason` `layout-check`). */
function refuseWaitingTiles(version: LayerVersionDoc): void {
    if (waitsForTiles(version.help)) {
        throw new ApiError('apiError.imagery.layoutWaits');
    }
}

/** The attempts the job goes on with: the dispatcher starts one more, for the admin's points, whatever the runs before them used. */
export function attemptForPoints(job: JobDoc): Pick<JobDoc, 'attempt'> {
    return (job.attempt ?? 0) >= JOB_MAX_ATTEMPTS ? { attempt: JOB_MAX_ATTEMPTS - 1 } : {};
}

/**
 * The step the points resume: `georef` for a frame; `place` for an archive series, whose steps have no `georef` and which places the
 * series from the owner's pairs (`pipeline/src/hcm_pipeline/placing/owner.py`; a stray `georef` step was written before 2026-11-10).
 */
function resumedStep(job: JobDoc): 'georef' | 'place' {
    return job.type === 'archive-series' ? 'place' : 'georef';
}

/** A `needs_gcps` version continues its own job (the dispatcher starts it again; the pipeline fits from `georef`). */
async function resumeIn(transaction: DocumentTransaction, resume: Resume): Promise<Response> {
    const { request, georef } = resume;
    const versionPath = FIRESTORE_PATHS.layerVersion(request.cityId, request.versionId);
    const jobPath = FIRESTORE_PATHS.job(request.cityId, request.versionId);
    const [version, job] = requireWaiting(
        await transaction.get(versionPath, layerVersionDocSchema),
        await transaction.get(jobPath, jobDocSchema),
    );
    const stamp = stampOf(resume.by, resume.now);
    const crop = pickDefined(request, ['crop', 'marginMode']);
    await transaction.set(versionPath, layerVersionDocSchema, {
        ...omit(version, ['error']),
        state: 'processing',
        georef,
        ...crop,
        ...stamp,
    });
    const steps = { ...job.steps, [resumedStep(job)]: { status: 'pending' as const } };
    await transaction.set(jobPath, jobDocSchema, {
        ...omit(job, ['waitReason', 'error', 'placingPoints']),
        ...attemptForPoints(job),
        status: 'queued',
        steps,
        ...stamp,
    });
    return { jobId: version.jobId, versionId: request.versionId, resumed: true };
}

/**
 * The version that may store points without starting a run: one waiting for points (not a layout check). A published or
 * awaiting-approval version keeps the points its tiles were made with; new points there go through a new rendition.
 */
function requireSaveable(version: LayerVersionDoc | undefined): LayerVersionDoc {
    if (version?.state !== 'needs_gcps') {
        throw new ApiError('apiError.imagery.versionState');
    }
    refuseWaitingTiles(version);
    return version;
}

/** Stores the fitted points on the waiting version without changing its state or queuing any job (`saveOnly: true`). */
async function savePointsIn(transaction: DocumentTransaction, resume: Resume): Promise<Response> {
    const { request, georef } = resume;
    const versionPath = FIRESTORE_PATHS.layerVersion(request.cityId, request.versionId);
    const version = requireSaveable(await transaction.get(versionPath, layerVersionDocSchema));
    const crop = pickDefined(request, ['crop', 'marginMode']);
    await transaction.set(versionPath, layerVersionDocSchema, { ...version, georef, ...crop, ...stampOf(resume.by, resume.now) });
    return { jobId: version.jobId, versionId: request.versionId, resumed: false };
}

function rendition(request: Request, version: LayerVersionDoc): Pick<Regeoref, 'georef' | 'crop' | 'marginMode' | 'fullResolution'> {
    if (request.fullResolution !== true) {
        return { georef: refitted(request), ...pickDefined(request, ['crop', 'marginMode']) };
    }
    return redrawFields(version);
}

function redrawFields(version: LayerVersionDoc): Pick<Regeoref, 'georef' | 'crop' | 'marginMode' | 'fullResolution'> {
    if (version.nativeResolution === undefined && version.output?.cogPath === undefined) {
        throw new ApiError('apiError.imagery.redrawResolution');
    }
    if (version.georef === undefined) {
        throw new ApiError('apiError.imagery.versionState');
    }
    return { fullResolution: true, georef: version.georef, ...pickDefined(version, ['crop', 'marginMode']) };
}

/** A new `regeoref` job and version for a published or awaiting-approval version. */
async function regeoref(deps: SaveGcpsDeps, caller: VerifiedCaller, request: Request, version: LayerVersionDoc): Promise<Response> {
    if (!REGEOREF_FROM.has(version.state)) {
        throw new ApiError('apiError.imagery.versionState');
    }
    const started = await startRegeoref(deps, {
        cityId: request.cityId,
        base: version,
        origin: 'regeoref',
        ...rendition(request, version),
        by: caller.uid,
        // M16: every pair editable, the manual route; the pipeline measures both fits on its disabled pairs.
        recalibration: { route: 'manual' },
    });
    return { ...started, resumed: false };
}

/** Where the points go: stored on the version (`saveOnly`), the waiting job itself, or a new rendition of the version. */
async function save(deps: SaveGcpsDeps, caller: VerifiedCaller, request: Request, version: LayerVersionDoc): Promise<Response> {
    if (request.fullResolution === true) {
        return regeoref(deps, caller, request, version);
    }
    if (request.saveOnly === true || version.state === 'needs_gcps') {
        const resume = { request, georef: refitted(request), by: caller.uid, now: deps.clock.now() };
        const write = request.saveOnly === true ? savePointsIn : resumeIn;
        return deps.documents.transaction((transaction) => write(transaction, resume));
    }
    return regeoref(deps, caller, request, version);
}

const FINISHED: ReadonlySet<JobStatus> = new Set(FINISHED_JOB_STATUSES);

function drawingBase(job: JobDoc | undefined, base: string): boolean {
    return job?.params['fullResolution'] === true && job.params['basedOn'] === base && !FINISHED.has(job.status);
}

/** A second delivery of the redraw returns the job already holding the layer for this base. */
async function pendingRedraw(transaction: DocumentTransaction, cityId: string, version: LayerVersionDoc): Promise<Response | undefined> {
    const layer = await transaction.get(FIRESTORE_PATHS.layer(cityId, version.layerId), layerDocSchema);
    const id = layer?.pendingVersion;
    if (id === undefined) {
        return undefined;
    }
    const job = await transaction.get(FIRESTORE_PATHS.job(cityId, id), jobDocSchema);
    return drawingBase(job, version.jobId) ? { jobId: id, versionId: id, resumed: false } : undefined;
}

function redrawConflict(request: Request, error: unknown): boolean {
    if (request.fullResolution !== true || !(error instanceof ApiError)) {
        return false;
    }
    return error.code === 'apiError.layers.busy' || error.code === 'apiError.imagery.versionState';
}

async function saveOrExisting(deps: SaveGcpsDeps, caller: VerifiedCaller, request: Request, version: LayerVersionDoc): Promise<Response> {
    try {
        return await save(deps, caller, request, version);
    } catch (error) {
        if (redrawConflict(request, error)) {
            const existing = await deps.documents.transaction((transaction) => pendingRedraw(transaction, request.cityId, version));
            if (existing !== undefined) {
                return existing;
            }
        }
        throw error;
    }
}

async function imagerySaveGcps(deps: SaveGcpsDeps, caller: VerifiedCaller, request: Request): Promise<Response> {
    const city = await requireCity(deps.documents, request.cityId);
    const version = await requireVersion(deps.documents, request.cityId, request.versionId);
    if (!gcpsInside(request.gcps, requireScan(version), city.bounds)) {
        throw new ApiError('apiError.imagery.gcpOutside');
    }
    const response = await saveOrExisting(deps, caller, request, version);
    deps.log.info('georeferencing points saved', {
        uid: caller.uid,
        cityId: request.cityId,
        versionId: request.versionId,
        resumed: response.resumed,
    });
    return response;
}

/** The `imagery-saveGcps` callable. */
export function saveGcpsFunction(getDeps: () => SaveGcpsDeps & CallableDeps) {
    return defineCallable('imagery.saveGcps', imagerySaveGcps, getDeps);
}
