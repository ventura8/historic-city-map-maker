import '../global-options.js';

import { FIRESTORE_PATHS, localImportDocSchema, type CallableRequest, type CallableResponse, type LocalImportDoc } from '@hcm/shared';

import type { VerifiedCaller } from '../api/access.js';
import { ApiError } from '../api/api-error.js';
import { defineCallable, type CallableDeps } from '../api/callable.js';
import type { Ports } from '../ports/index.js';
import { requireCity } from './records.js';

export type RemoveLocalDeps = Pick<Ports, 'documents' | 'clock' | 'log'>;

/** The states an item may be removed in: no computer reads it (still waiting), or it ended `failed`. */
const REMOVABLE: ReadonlySet<LocalImportDoc['state']> = new Set(['queued', 'failed']);

/**
 * `imagery.removeLocalReplace` (the city's owner and admins; live report of 2026-12-07; S-A236-HAPPY-REMOVE): removes a replacement
 * that still waits for its computer, or that failed, so its layer can be queued again (a waiting item held the layer:
 * `apiError.imagery.localQueued`, and one queued for a computer that never asks waited for ever). Read again in a transaction: once a
 * computer claimed it (`reading`, `scanned`, `waiting`) it is refused with `apiError.imagery.localUnderWay`.
 */
async function removeLocalReplace(
    deps: RemoveLocalDeps,
    caller: VerifiedCaller,
    request: CallableRequest<'imagery.removeLocalReplace'>,
): Promise<CallableResponse<'imagery.removeLocalReplace'>> {
    await requireCity(deps.documents, request.cityId);
    const path = FIRESTORE_PATHS.localImport(request.cityId, request.itemId);
    const removed = await deps.documents.transaction(async (transaction) => {
        const item = await transaction.get(path, localImportDocSchema);
        if (item === undefined) {
            throw new ApiError('apiError.notFound');
        }
        if (!REMOVABLE.has(item.state)) {
            throw new ApiError('apiError.imagery.localUnderWay');
        }
        await transaction.delete(path);
        return item;
    });
    deps.log.info('local replacement removed', {
        uid: caller.uid,
        cityId: request.cityId,
        itemId: request.itemId,
        layerId: removed.layerId,
        state: removed.state,
        machine: removed.machine ?? 'any',
    });
    return { itemId: request.itemId };
}

/** The `imagery-removeLocalReplace` callable. */
export function removeLocalReplaceFunction(getDeps: () => RemoveLocalDeps & CallableDeps) {
    return defineCallable('imagery.removeLocalReplace', removeLocalReplace, getDeps);
}
