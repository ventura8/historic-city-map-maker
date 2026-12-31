import '../global-options.js';

import {
    FIRESTORE_PATHS,
    LOCAL_IMPORT_MAX_WAITING,
    LOCAL_IMPORT_PENDING,
    historyEntryDocSchema,
    historyEntryId,
    archiveDocSchema,
    layerDocSchema,
    layerVersionDocSchema,
    localImportDocSchema,
    timestampFromDate,
    type CallableRequest,
    type CallableResponse,
    type LayerDoc,
    type LocalImportDoc,
    workerDocSchema,
    type WorkerDoc,
} from '@hcm/shared';

import type { VerifiedCaller } from '../api/access.js';
import { ApiError } from '../api/api-error.js';
import { defineCallable, type CallableDeps } from '../api/callable.js';
import type { DocumentTransaction } from '../ports/documents.js';
import type { Ports } from '../ports/index.js';
import { refuseBusyLayer } from './limits.js';
import { requireCity } from './records.js';
import { jobIdFor } from './versions.js';

export type QueueLocalDeps = Pick<Ports, 'documents' | 'clock' | 'log'>;

type Request = CallableRequest<'imagery.queueLocalReplace'>;
type Item = Request['items'][number];

/** The audit's field name in the layer's History entry: which queued item, whose document names the path and the computer. */
const LOCAL_IMPORT_FIELD = 'localImport';

/** The city's items still waiting for a worker (queued, reading or scanned): the cap and the layers they hold. */
async function pendingItems(documents: Ports['documents'], cityId: string): Promise<LocalImportDoc[]> {
    const found = await documents.query(FIRESTORE_PATHS.localImports(cityId), localImportDocSchema, {
        where: [['state', 'in', [...LOCAL_IMPORT_PENDING]]],
    });
    return found.documents.map((item) => item.data);
}

/** `apiError.imagery.localQueueFull` beyond the per-city cap, `apiError.imagery.localQueued` for a layer already waiting. */
function refuseCrowded(pending: readonly LocalImportDoc[], request: Request): void {
    if (pending.length + request.items.length > LOCAL_IMPORT_MAX_WAITING) {
        throw new ApiError('apiError.imagery.localQueueFull');
    }
    const held = new Set(pending.map((item) => item.layerId));
    if (request.items.some((item) => held.has(item.layerId))) {
        throw new ApiError('apiError.imagery.localQueued');
    }
}

/** How many of the city's computers one queue reads to check the names it was given. */
const COMPUTERS_MAX = 50;

/** The city's connected computers that say their name (`host`): disconnected or removed ones never claim. */
async function knownComputers(documents: Ports['documents'], cityId: string): Promise<WorkerDoc[]> {
    const found = await documents.query(FIRESTORE_PATHS.workers(cityId), workerDocSchema, { limit: COMPUTERS_MAX });
    return found.documents.map((each) => each.data).filter((worker) => worker.host !== undefined && worker.revokedAt === undefined);
}

/** The computer's name as its worker claims by it (`host`), found by that name or the owner's name for it, without case. */
function hostNamed(computers: readonly WorkerDoc[], typed: string): string | undefined {
    const wanted = typed.toLowerCase();
    return computers.find((worker) => [worker.host, worker.name].some((name) => name?.toLowerCase() === wanted))?.host;
}

/**
 * Live report of 2026-12-07: "nuc" was queued while the worker says "Asus-NUC", and the item waited for ever. Each named computer must
 * be one of the city's (its own name or the owner's name for it); the item keeps the name the worker claims by. Refused with
 * `apiError.imagery.localUnknownComputer`, which names the computers it could be.
 */
async function withKnownComputers(documents: Ports['documents'], request: Request): Promise<Request> {
    if (request.items.every((item) => item.machine === undefined)) {
        return request;
    }
    const computers = await knownComputers(documents, request.cityId);
    const items = request.items.map((item) => {
        if (item.machine === undefined) {
            return item;
        }
        const host = hostNamed(computers, item.machine);
        if (host === undefined) {
            const names = computers.map((worker) => String(worker.host));
            throw new ApiError('apiError.imagery.localUnknownComputer', { computer: item.machine, computers: names.join(', ') || '-' });
        }
        return { ...item, machine: host };
    });
    return { ...request, items };
}

/** The layer, existing and with no version waiting (`apiError.notFound`, `apiError.layers.busy`). */
async function requireFreeLayer(transaction: DocumentTransaction, cityId: string, layerId: string): Promise<LayerDoc> {
    const layer = await transaction.get(FIRESTORE_PATHS.layer(cityId, layerId), layerDocSchema);
    if (layer === undefined) {
        throw new ApiError('apiError.notFound');
    }
    if (layer.pendingVersion !== undefined) {
        throw new ApiError('apiError.layers.busy');
    }
    return layer;
}

/** Who queues, by the server's clock. */
interface By {
    readonly uid: string;
    readonly now: Date;
}

interface Queued {
    readonly id: string;
    readonly item: Item;
    readonly layer: LayerDoc;
    readonly originals: LocalImportDoc['originals'];
}

/** The item's document, `queued`, stamped by the caller and the server's clock. */
function itemDoc({ item, originals }: Queued, uid: string, now: Date): LocalImportDoc {
    const at = timestampFromDate(now);
    return {
        layerId: item.layerId,
        path: item.path,
        ...(item.machine === undefined ? {} : { machine: item.machine }),
        ...(originals === undefined ? {} : { originals }),
        state: 'queued',
        createdBy: uid,
        createdAt: at,
        updatedBy: uid,
        updatedAt: at,
    };
}

/**
 * The audit (DECISIONS §M20-23): one `update` entry in each replaced layer's History, written by this callable (no layer write
 * happens, so no trigger writes one). `previous` is the layer as it is, so a revert of it changes nothing; `changedFields` names the
 * item (`localImport/<id>`), whose server-owned document keeps who queued which path for which computer.
 */
async function writeAudit(transaction: DocumentTransaction, cityId: string, queued: Queued, by: By): Promise<void> {
    const { uid, now } = by;
    const audited = { entity: 'layer', cityId, entityId: queued.item.layerId } as const;
    await transaction.set(FIRESTORE_PATHS.historyEntry(audited, historyEntryId(now, queued.id)), historyEntryDocSchema, {
        cityId,
        entity: 'layer',
        entityId: queued.item.layerId,
        action: 'update',
        previous: { ...queued.layer },
        changedFields: [`${LOCAL_IMPORT_FIELD}/${queued.id}`],
        updatedBy: uid,
        updatedAt: timestampFromDate(now),
    });
}

/** Resolve the archive inside this city and bind the add-only import to the computer that scanned it. */
async function originalsOf(
    transaction: DocumentTransaction,
    cityId: string,
    layer: LayerDoc,
    item: Item,
): Promise<LocalImportDoc['originals']> {
    if (!item.addSheets) {
        return undefined;
    }
    if (item.addSheets !== layer.currentVersion) {
        throw new ApiError('apiError.layers.busy');
    }
    const { archiveId, seriesId } = await archiveSourceOf(transaction, cityId, item.layerId, item.addSheets);
    const archive = await transaction.get(FIRESTORE_PATHS.archive(cityId, archiveId), archiveDocSchema);
    if (archive === undefined) {
        throw new ApiError('apiError.imagery.archiveMissing');
    }
    return { archiveId, seriesId, workerId: archive.workerId, versionId: item.addSheets };
}

/** The archive and series of the layer's version the sheets are added to; it must be an archive version of that layer. */
async function archiveSourceOf(transaction: DocumentTransaction, cityId: string, layerId: string, versionId: string) {
    const version = await transaction.get(FIRESTORE_PATHS.layerVersion(cityId, versionId), layerVersionDocSchema);
    const source = version?.layerId === layerId ? version.source : undefined;
    if (source?.kind !== 'archive') {
        throw new ApiError('apiError.imagery.archiveMissing');
    }
    return source;
}

/** Every layer checked, then every item and its audit written, in one transaction (all queued or none). */
async function writeItems(deps: QueueLocalDeps, request: Request, uid: string, now: Date): Promise<Queued[]> {
    return deps.documents.transaction(async (transaction) => {
        const queued: Queued[] = [];
        for (const [index, item] of request.items.entries()) {
            const layer = await requireFreeLayer(transaction, request.cityId, item.layerId);
            const originals = await originalsOf(transaction, request.cityId, layer, item);
            // An id keeps the moment and only the start of the layer's name: layers named alike in one queue need moments of their own.
            queued.push({ id: jobIdFor('li', new Date(now.getTime() + index), item.layerId), item, layer, originals });
        }
        for (const each of queued) {
            await transaction.create(FIRESTORE_PATHS.localImport(request.cityId, each.id), localImportDocSchema, itemDoc(each, uid, now));
            await writeAudit(transaction, request.cityId, each, { uid, now });
        }
        return queued;
    });
}

/**
 * `imagery.queueLocalReplace` (the city's owner and admins; `docs/research/M20-import-local.md` §23; S-A236-*): queues "replace
 * layer `L` with the file at `P`" for the city's workers. Each layer must exist, have no version waiting and no job under way; a
 * layer already queued is refused (`apiError.imagery.localQueued`), as is more than 50 waiting per city
 * (`apiError.imagery.localQueueFull`). The path is only a request: the worker reads it only inside the folders its owner allowed
 * on that computer, whatever this callable accepted.
 */
async function queueLocalReplace(
    deps: QueueLocalDeps,
    caller: VerifiedCaller,
    asked: Request,
): Promise<CallableResponse<'imagery.queueLocalReplace'>> {
    await requireCity(deps.documents, asked.cityId);
    const request = await withKnownComputers(deps.documents, asked);
    refuseCrowded(await pendingItems(deps.documents, request.cityId), request);
    for (const item of request.items) {
        await refuseBusyLayer(deps.documents, request.cityId, item.layerId);
    }
    const now = deps.clock.now();
    const queued = await writeItems(deps, request, caller.uid, now);
    for (const each of queued) {
        deps.log.info('local replacement queued', {
            uid: caller.uid,
            cityId: request.cityId,
            itemId: each.id,
            layerId: each.item.layerId,
            path: each.item.path,
            machine: each.item.machine ?? 'any',
        });
    }
    return { items: queued.map((each) => ({ id: each.id, layerId: each.item.layerId })) };
}

/** The `imagery-queueLocalReplace` callable. */
export function queueLocalReplaceFunction(getDeps: () => QueueLocalDeps & CallableDeps) {
    return defineCallable('imagery.queueLocalReplace', queueLocalReplace, getDeps);
}
