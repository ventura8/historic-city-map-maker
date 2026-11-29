/**
 * The Imagery area's parts in lazy chunks of their own, so the `imagery` chunk stays within its budget
 * (`scripts/ci/check_bundle_budget.py`): **Join with…** on an archive map's page (`archive-join.ts`, fetched the first time such
 * a page asks for the year's other maps) and the GeoTIFF upload (`upload.ts`, fetched when the first file is chosen; its
 * state's shape stays in the area's chunk, `upload-state.ts`) and the order card's actions (`orders/order-actions.ts`, fetched on the
 * first one; their idle state is `orders/idle.ts`).
 */
import { lazyPart } from '../content/lazy-part.js';
import type { ContentServices } from '../content/services.js';
import type { OrderActions } from './orders/order-actions.js';
import type { OrderActionsState } from './orders/idle.js';
import type { ImageryIntents } from './state.js';
import type { UploadState } from './upload-state.js';

/** The two intents of **Join with…**; a chunk that does not arrive offers no map and joins none. */
export function archiveJoinIntents(services: ContentServices): Pick<ImageryIntents, 'archiveJoinCandidates' | 'joinArchive'> {
    const join = lazyPart(() => import('./archive-join.js'), services);
    return {
        archiveJoinCandidates: async (version) => {
            const part = join.loaded() ?? (await join.use());
            return part === null ? [] : part.archiveJoinCandidates(services, version);
        },
        joinArchive: async (versionIds, targetLayerId) => {
            const part = join.loaded() ?? (await join.use());
            return part === null ? null : part.joinArchiveMaps(services, versionIds, targetLayerId);
        },
    };
}

type UploadIntents = Pick<ImageryIntents, 'chooseFile' | 'setYear' | 'startUpload' | 'cancelUpload' | 'resetUpload'>;

/** The upload's door: its intents, and whether a file is being sent or checked (a reload would end it). */
export interface UploadDoor {
    busy(): boolean;
    readonly intents: UploadIntents;
}

export function uploadDoor(
    services: ContentServices,
    changed: (state: UploadState) => void,
    replaceLayer: () => string | null,
): UploadDoor {
    const uploader = lazyPart(async () => new (await import('./upload.js')).RasterUploader(services, services.uploads, changed), services);
    return {
        busy: () => uploader.loaded()?.busy ?? false,
        intents: {
            chooseFile: async (file) => {
                const layerId = replaceLayer();
                await (uploader.loaded() ?? (await uploader.use()))?.choose(file, layerId);
            },
            setYear: (text) => {
                uploader.loaded()?.setYear(text);
            },
            startUpload: () => {
                uploader.loaded()?.start();
            },
            cancelUpload: () => {
                uploader.loaded()?.cancel();
            },
            resetUpload: () => {
                uploader.loaded()?.reset();
            },
        },
    };
}

/** M4: the order card's actions (`docs/research/M4-interfaces.md` §1.7); a chunk that does not arrive runs none. */
export function orderIntents(
    services: ContentServices,
    changed: (state: OrderActionsState) => void,
): Pick<ImageryIntents, 'markOrdered' | 'checkOrder' | 'cancelOrder' | 'markUnusable'> {
    const orders = lazyPart(async () => new (await import('./orders/order-actions.js')).OrderActions(services, changed), services);
    const run = async (action: (part: OrderActions) => Promise<boolean>): Promise<boolean> => {
        // Once the actions are here they run at once, so the running action shows in the same turn, as before the split.
        const part = orders.loaded() ?? (await orders.use());
        return part === null ? false : action(part);
    };
    return {
        markOrdered: (id) => run((part) => part.markOrdered(id)),
        checkOrder: (id) => run((part) => part.checkOrder(id)),
        cancelOrder: (id) => run((part) => part.cancelOrder(id)),
        markUnusable: (id, reason) => run((part) => part.markUnusable(id, reason)),
    };
}
