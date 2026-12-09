import '../global-options.js';

import {
    FIRESTORE_PATHS,
    insideBox,
    multiSheetArchive,
    versionSheetDocSchema,
    type CallableRequest,
    type CallableResponse,
    type LayerVersionDoc,
    type VersionSheetDoc,
} from '@hcm/shared';

import type { VerifiedCaller } from '../api/access.js';
import { ApiError } from '../api/api-error.js';
import { defineCallable, type CallableDeps } from '../api/callable.js';
import { omit } from '../api/objects.js';
import { gcpsInside } from './geometry.js';
import { requireCity, requireVersion, stampOf } from './records.js';
import { startRegeoref, type RegeorefDeps } from './regeoref.js';
import { refitted } from './save-gcps.js';
import { listSheets, resumeSheets, type Parked, type ParkedDeps } from './sheets-parked.js';

/**
 * M20 §24 (`docs/research/M20-import-local.md`): per-sheet georeferencing of an archive series whose sheets do not fit one transform.
 * `imagery.saveSheetGcps` keeps one sheet's pairs and fit, `imagery.excludeSheet` leaves a sheet out or brings it back, and
 * `imagery.applySheets` starts a new rendition whose warp reads those sheets (`params.sheetsFrom`). Nothing is rendered until then.
 */
export type SheetsDeps = RegeorefDeps & ParkedDeps;

type SheetRequest = CallableRequest<'imagery.excludeSheet'>;

/** The states a rendered series' sheets are edited and applied in. */
const SHEETS_FROM: ReadonlySet<LayerVersionDoc['state']> = new Set<LayerVersionDoc['state']>([
    'published',
    'awaiting_approval',
    'needs_gcps',
]);

/** An archive version with its scan, rendered or parked for points, else `apiError.imagery.notSeries` or `versionState`. */
function requireSeries(version: LayerVersionDoc): LayerVersionDoc & { readonly scan: NonNullable<LayerVersionDoc['scan']> } {
    if (!multiSheetArchive(version) || version.scan === undefined) {
        throw new ApiError('apiError.imagery.notSeries');
    }
    if (!SHEETS_FROM.has(version.state)) {
        throw new ApiError('apiError.imagery.versionState');
    }
    return { ...version, scan: version.scan };
}

/** The sheet, read with its path, else `apiError.notFound`. */
async function requireSheet(deps: SheetsDeps, request: SheetRequest | CallableRequest<'imagery.saveSheetGcps'>) {
    requireSeries(await requireVersion(deps.documents, request.cityId, request.versionId));
    const path = FIRESTORE_PATHS.versionSheet(request.cityId, request.versionId, request.sheetId);
    const sheet = await deps.documents.get(path, versionSheetDocSchema);
    if (sheet === undefined) {
        throw new ApiError('apiError.notFound');
    }
    return { path, sheet };
}

/** Every pair inside the sheet (`gcpOutsideSheet`), on the scan and in the city (`gcpOutside`). */
async function requireInside(deps: SheetsDeps, request: CallableRequest<'imagery.saveSheetGcps'>, sheet: VersionSheetDoc): Promise<void> {
    if (!request.gcps.every((gcp) => insideBox(sheet.box, gcp.pixel))) {
        throw new ApiError('apiError.imagery.gcpOutsideSheet');
    }
    const city = await requireCity(deps.documents, request.cityId);
    const version = await requireVersion(deps.documents, request.cityId, request.versionId);
    if (version.scan === undefined || !gcpsInside(request.gcps, version.scan, city.bounds)) {
        throw new ApiError('apiError.imagery.gcpOutside');
    }
}

async function saveSheetGcps(
    deps: SheetsDeps,
    caller: VerifiedCaller,
    request: CallableRequest<'imagery.saveSheetGcps'>,
): Promise<CallableResponse<'imagery.saveSheetGcps'>> {
    const { path, sheet } = await requireSheet(deps, request);
    await requireInside(deps, request, sheet);
    const georef = refitted(request);
    await deps.documents.set(path, versionSheetDocSchema, { ...sheet, georef, ...stampOf(caller.uid, deps.clock.now()) });
    deps.log.info('sheet points saved', {
        uid: caller.uid,
        cityId: request.cityId,
        versionId: request.versionId,
        sheetId: request.sheetId,
    });
    const checkpoint = georef.checkpointRmseM === undefined ? {} : { checkpointRmseM: georef.checkpointRmseM };
    return { sheetId: request.sheetId, fitRmseM: georef.fitRmseM ?? 0, ...checkpoint };
}

async function excludeSheet(
    deps: SheetsDeps,
    caller: VerifiedCaller,
    request: SheetRequest,
): Promise<CallableResponse<'imagery.excludeSheet'>> {
    const { path, sheet } = await requireSheet(deps, request);
    const kept: VersionSheetDoc = request.excluded ? { ...sheet, excluded: true } : omit(sheet, ['excluded']);
    await deps.documents.set(path, versionSheetDocSchema, { ...kept, ...stampOf(caller.uid, deps.clock.now()) });
    deps.log.info('sheet exclusion saved', {
        uid: caller.uid,
        cityId: request.cityId,
        versionId: request.versionId,
        sheetId: request.sheetId,
        excluded: request.excluded,
    });
    return { sheetId: request.sheetId, excluded: request.excluded };
}

async function sheetDocs(deps: SheetsDeps, cityId: string, versionId: string) {
    return (await deps.documents.query(FIRESTORE_PATHS.versionSheets(cityId, versionId), versionSheetDocSchema)).documents;
}

async function applySheets(
    deps: SheetsDeps,
    caller: VerifiedCaller,
    request: CallableRequest<'imagery.applySheets'>,
): Promise<CallableResponse<'imagery.applySheets'>> {
    const version = requireSeries(await requireVersion(deps.documents, request.cityId, request.versionId));
    const sheets = await sheetDocs(deps, request.cityId, request.versionId);
    const series = { ...request, version, sheets, by: caller.uid };
    if (sheets.length === 0 || request.listOnly === true) {
        const listed = await listSheets(deps, series);
        if (listed !== undefined) {
            return listed;
        }
    } else if (version.state === 'needs_gcps') {
        return resumeSheets(deps, series);
    }
    return renderSheets(deps, series);
}

async function renderSheets(deps: SheetsDeps, series: Parked): Promise<CallableResponse<'imagery.applySheets'>> {
    const { version, sheets } = series;
    if (version.georef === undefined) {
        throw new ApiError('apiError.imagery.notSeries');
    }
    if (sheets.length > 0 && sheets.every((found) => found.data.excluded === true)) {
        throw new ApiError('apiError.imagery.allSheetsExcluded');
    }
    const started = await startRegeoref(deps, {
        cityId: series.cityId,
        base: version,
        origin: 'regeoref',
        georef: version.georef,
        by: series.by,
        sheetsFrom: version.jobId,
        fullResolution: sheets.length === 0,
    });
    deps.log.info('series rendered with its sheets', {
        uid: series.by,
        cityId: series.cityId,
        versionId: series.versionId,
        jobId: started.jobId,
    });
    return started;
}

/** The `imagery-saveSheetGcps` callable. */
export function saveSheetGcpsFunction(getDeps: () => SheetsDeps & CallableDeps) {
    return defineCallable('imagery.saveSheetGcps', saveSheetGcps, getDeps);
}

/** The `imagery-excludeSheet` callable. */
export function excludeSheetFunction(getDeps: () => SheetsDeps & CallableDeps) {
    return defineCallable('imagery.excludeSheet', excludeSheet, getDeps);
}

/** The `imagery-applySheets` callable. */
export function applySheetsFunction(getDeps: () => SheetsDeps & CallableDeps) {
    return defineCallable('imagery.applySheets', applySheets, getDeps);
}
