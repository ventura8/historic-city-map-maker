import { FIRESTORE_PATHS, JOIN_MAX_PARTS, layerDocSchema, layerVersionDocSchema, type JoinPart, type LayerVersionDoc } from '@hcm/shared';

import { ApiError } from '../api/api-error.js';
import type { DocumentReader } from '../ports/documents.js';
import { isUsablePart, refuseHeldPart } from './join-parts.js';
import { requireVersion } from './records.js';

/** An archive join's request. */
export interface ArchiveJoinRequest {
    readonly cityId: string;
    readonly versionIds: readonly string[];
    /** The layer the parts join onto as its next version, replacing its parts (2026-11-23). */
    readonly targetLayerId?: string | undefined;
}

/** One part as read: its version id and document. */
export interface Part {
    readonly id: string;
    readonly version: LayerVersionDoc;
}

/** The name the owner knows a map by, for the refusals. */
function nameOf(version: LayerVersionDoc): string {
    return version.label.ro;
}

/** An archive map still usable (published, approved, awaiting approval). */
function usableMap(version: LayerVersionDoc): boolean {
    return version.source?.kind === 'archive' && isUsablePart(version);
}

/** A scan with points of its own (not a file's embedded georeference): what the join warps each part with. */
function pointed(version: LayerVersionDoc): boolean {
    const method = version.georef?.method;
    return version.scan !== undefined && method !== undefined && method !== 'embedded';
}

/** A part the join can take: an archive map, usable, with a scan and its own points; else the plain refusal. */
function requirePart(version: LayerVersionDoc): void {
    if (!usableMap(version)) {
        throw new ApiError('apiError.imagery.joinPartGone', { frame: nameOf(version) });
    }
    if (!pointed(version)) {
        throw new ApiError('apiError.imagery.joinNeedsPoints', { map: nameOf(version) });
    }
}

function publishedArchive(version: LayerVersionDoc, parts: readonly JoinPart[]): boolean {
    return version.state === 'published' && parts.every((part) => part.entityId === part.versionId);
}

function canExtend(request: ArchiveJoinRequest, members: number): boolean {
    return request.targetLayerId === undefined && request.versionIds.length === 2 && members < JOIN_MAX_PARTS;
}

function hasMosaicOutput(output: LayerVersionDoc['output']): boolean {
    return output?.cogPath !== undefined || output?.tiles !== undefined;
}

function requireMosaic(version: LayerVersionDoc, parts: readonly JoinPart[], request: ArchiveJoinRequest): void {
    if (!publishedArchive(version, parts)) {
        throw new ApiError('apiError.imagery.joinPartGone', { frame: nameOf(version) });
    }
    if (!canExtend(request, parts.length)) {
        throw new ApiError('apiError.invalidRequest');
    }
    if (!hasMosaicOutput(version.output)) {
        throw new ApiError('apiError.imagery.joinPartMissing', { frame: nameOf(version) });
    }
}

function requireFirstInput(version: LayerVersionDoc, request: ArchiveJoinRequest): void {
    if (version.source?.kind === 'join') {
        requireMosaic(version, version.source.parts, request);
    } else {
        requirePart(version);
    }
}

async function currentVersionId(reader: DocumentReader, cityId: string, layerId: string | undefined): Promise<string | undefined> {
    if (layerId === undefined) {
        return undefined;
    }
    const layer = await reader.get(FIRESTORE_PATHS.layer(cityId, layerId), layerDocSchema);
    return layer?.currentVersion;
}

/** A published join remembers the sheet layer even when its recorded version has since been replaced. */
async function recordedLayers(reader: DocumentReader, request: ArchiveJoinRequest): Promise<Map<string, string>> {
    const { cityId, targetLayerId } = request;
    const id = await currentVersionId(reader, cityId, targetLayerId);
    const join = id === undefined ? undefined : await reader.get(FIRESTORE_PATHS.layerVersion(cityId, id), layerVersionDocSchema);
    const parts = join?.source?.kind === 'join' ? join.source.parts : [];
    return new Map(parts.filter((part) => part.entityId === part.versionId).map((part) => [part.versionId, part.layerId]));
}

function currentSheet(version: LayerVersionDoc | undefined, layerId: string): version is LayerVersionDoc {
    return version?.layerId === layerId && usableMap(version) && pointed(version);
}

/** Prefer a sheet's current usable scan. The target itself can now show the mosaic, so keep its recorded sheet in that case. */
async function sheetVersion(reader: DocumentReader, cityId: string, id: string, layerId: string | undefined): Promise<Part> {
    const current = await currentVersionId(reader, cityId, layerId);
    if (current !== undefined && current !== id && layerId !== undefined) {
        const version = await reader.get(FIRESTORE_PATHS.layerVersion(cityId, current), layerVersionDocSchema);
        if (currentSheet(version, layerId)) {
            return { id: current, version };
        }
    }
    return { id, version: await requireVersion(reader, cityId, id) };
}

export async function readParts(reader: DocumentReader, request: ArchiveJoinRequest): Promise<Part[]> {
    const ids = [...new Set(request.versionIds)];
    if (ids.length < 2) {
        throw new ApiError('apiError.invalidRequest', undefined, [{ path: 'versionIds', code: 'validation.value' }]);
    }
    const parts: Part[] = [];
    const layers = await recordedLayers(reader, request);
    for (const id of ids) {
        const part = await sheetVersion(reader, request.cityId, id, layers.get(id));
        const { version } = part;
        if (parts.length === 0) {
            requireFirstInput(version, request);
        } else {
            requirePart(version);
        }
        await refuseHeldPart(reader, request.cityId, version);
        parts.push(part);
    }
    requireDistinctMaps(parts);
    return parts;
}

function requireDistinctMaps(parts: readonly Part[]): void {
    const layers = parts.flatMap(({ version }) =>
        version.source?.kind === 'join'
            ? [...new Set([version.layerId, ...version.source.parts.map((part) => part.layerId)])]
            : [version.layerId],
    );
    if (new Set(layers).size < layers.length) {
        throw new ApiError('apiError.imagery.joinSameLayer');
    }
}
