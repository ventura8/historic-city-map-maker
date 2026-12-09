import '../global-options.js';

import {
    FIRESTORE_PATHS,
    localImportDocSchema,
    workerDocSchema,
    type CallableRequest,
    type CallableResponse,
    type LocalImportClaim,
    type LocalImportDoc,
    type LocalImportReason,
} from '@hcm/shared';

import type { VerifiedCaller } from '../api/access.js';
import { ApiError } from '../api/api-error.js';
import { defineCallable, type CallableDeps } from '../api/callable.js';
import type { DocumentTransaction } from '../ports/documents.js';
import type { Ports } from '../ports/index.js';
import { at, requireWorker, type WorkerCall } from './holder.js';
import { paired } from './pairing.js';
import { isWorkerPaused } from './pause-state.js';

export type LocalImportDeps = Pick<Ports, 'documents' | 'clock' | 'log'>;

/** The states a worker's report finds its item in; a refusal may also end one whose report was recorded but whose import broke. */
const READING: ReadonlySet<LocalImportDoc['state']> = new Set(['reading']);
const FAILABLE: ReadonlySet<LocalImportDoc['state']> = new Set(['reading', 'scanned']);

/** How many of the city's items one claim looks at (the cap of waiting items is 50). */
const CLAIM_SCAN = 60;

/** An item names no computer (any worker), or this one's name, without case. */
function forThisComputer(item: LocalImportDoc, host: string | undefined): boolean {
    return item.machine === undefined || item.machine.toLowerCase() === host?.toLowerCase();
}

/** A queued item of this computer, or one this very worker claimed and never finished (it restarted while reading). */
interface ClaimOptions {
    readonly host: string | undefined;
    readonly appendSheets: boolean;
}

/** An add-sheets item only for the worker that scanned the originals, and only when it can append. */
function originalsHere(item: LocalImportDoc, call: WorkerCall, options: ClaimOptions): boolean {
    return item.originals === undefined || (options.appendSheets && item.originals.workerId === call.workerId);
}

function claimable(item: LocalImportDoc, call: WorkerCall, options: ClaimOptions): boolean {
    if (!originalsHere(item, call, options)) {
        return false;
    }
    const mine = item.state === 'reading' && item.workerId === call.workerId;
    return (item.state === 'queued' || mine) && forThisComputer(item, options.host);
}

interface Candidate {
    readonly id: string;
    readonly item: LocalImportDoc;
}

/** The candidates, oldest first (by the queue's time, then by id). */
async function candidates(documents: Ports['documents'], call: WorkerCall, options: ClaimOptions): Promise<Candidate[]> {
    const found = await documents.query(FIRESTORE_PATHS.localImports(call.cityId), localImportDocSchema, {
        where: [['state', 'in', ['queued', 'reading']]],
        limit: CLAIM_SCAN,
    });
    return found.documents
        .filter((each) => claimable(each.data, call, options))
        .map((each) => ({ id: each.id, item: each.data }))
        .sort((a, b) => a.item.createdAt.seconds - b.item.createdAt.seconds || a.id.localeCompare(b.id));
}

/** The item one claim tries, and the computer asking. */
interface Wanted extends ClaimOptions {
    readonly id: string;
}

/** The item marked `reading` for this worker in a transaction that reads it again (another worker may have taken it). */
async function take(transaction: DocumentTransaction, call: WorkerCall, wanted: Wanted, now: Date) {
    const { id } = wanted;
    const path = FIRESTORE_PATHS.localImport(call.cityId, id);
    const item = await transaction.get(path, localImportDocSchema);
    if (item === undefined || !claimable(item, call, wanted)) {
        return undefined;
    }
    await transaction.set(path, localImportDocSchema, {
        ...item,
        state: 'reading',
        workerId: call.workerId,
        updatedBy: call.uid,
        updatedAt: at(now),
    });
    const originals = item.originals === undefined ? {} : { originals: item.originals };
    return { id, layerId: item.layerId, path: item.path, ...originals } satisfies LocalImportClaim;
}

/**
 * M20 §23, the claim that rides on `worker.hello` (`claimLocal`): the oldest queued item of this computer (no `machine`, or its
 * own name), marked `reading` for this worker; none when nothing waits. A worker that restarted while reading gets its own item again.
 * A computer the owner paused claims none (2026-12-07: a paused computer held what an unpaused one could have taken).
 */
export async function claimLocalImport(
    deps: LocalImportDeps,
    call: WorkerCall,
    options: ClaimOptions,
): Promise<LocalImportClaim | undefined> {
    const now = deps.clock.now();
    const worker = await deps.documents.get(FIRESTORE_PATHS.worker(call.cityId, call.workerId), workerDocSchema);
    if (worker !== undefined && isWorkerPaused(worker, now)) {
        return undefined;
    }
    for (const candidate of await candidates(deps.documents, call, options)) {
        const claimed = await deps.documents.transaction((transaction) => take(transaction, call, { id: candidate.id, ...options }, now));
        if (claimed !== undefined) {
            deps.log.info('local replacement claimed', { cityId: call.cityId, workerId: call.workerId, itemId: claimed.id });
            return claimed;
        }
    }
    return undefined;
}

/**
 * The item this worker is reading, or `apiError.notFound` (no such item) / `apiError.worker.notHolder` (another worker's, or no
 * longer `reading`).
 */
export async function requireReading(
    transaction: DocumentTransaction,
    call: WorkerCall,
    itemId: string,
    states: ReadonlySet<LocalImportDoc['state']> = READING,
): Promise<LocalImportDoc> {
    const item = await transaction.get(FIRESTORE_PATHS.localImport(call.cityId, itemId), localImportDocSchema);
    if (item === undefined) {
        throw new ApiError('apiError.notFound');
    }
    if (!states.has(item.state) || item.workerId !== call.workerId) {
        throw new ApiError('apiError.worker.notHolder');
    }
    return item;
}

/** The item in its next state, stamped. */
export function moved(item: LocalImportDoc, change: Partial<LocalImportDoc>, by: string, now: Date): LocalImportDoc {
    return { ...item, ...change, updatedBy: by, updatedAt: at(now) };
}

/** Which item fails, and why. */
interface ItemFailure {
    readonly itemId: string;
    readonly reason: LocalImportReason;
}

/** Ends the item `failed` with its reason, inside the caller's transaction. */
async function failItem(transaction: DocumentTransaction, call: WorkerCall, failure: ItemFailure, now: Date): Promise<void> {
    const item = await requireReading(transaction, call, failure.itemId, FAILABLE);
    const path = FIRESTORE_PATHS.localImport(call.cityId, failure.itemId);
    await transaction.set(path, localImportDocSchema, moved(item, { state: 'failed', reason: failure.reason }, call.uid, now));
}

/**
 * `worker.localImportFailed` (M20 §23; S-A236-BAD-WORKER-REFUSED): the worker refused the item it was reading before the file
 * became an archive (a path outside the allowed folders, a `..`, a device, a type its bytes do not show, a file it could not read).
 * The item ends `failed` with that reason, which the admin's card says with what to do; only the worker that claimed it may say so.
 */
async function localImportFailed(
    deps: LocalImportDeps,
    caller: VerifiedCaller,
    request: CallableRequest<'worker.localImportFailed'>,
): Promise<CallableResponse<'worker.localImportFailed'>> {
    const call: WorkerCall = { cityId: request.cityId, workerId: request.workerId, uid: caller.uid };
    const now = deps.clock.now();
    await deps.documents.transaction(async (transaction) => {
        await requireWorker(transaction, call);
        await failItem(transaction, call, request, now);
    });
    deps.log.warn('local replacement refused by the worker', {
        cityId: request.cityId,
        workerId: request.workerId,
        itemId: request.itemId,
        reason: request.reason,
    });
    return { itemId: request.itemId };
}

/** The `worker-localImportFailed` callable. */
export function localImportFailedFunction(getDeps: () => LocalImportDeps & CallableDeps) {
    return defineCallable('worker.localImportFailed', paired(localImportFailed), getDeps);
}
