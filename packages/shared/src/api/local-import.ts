/**
 * M20 §23 (`docs/research/M20-import-local.md` §23): `imagery.queueLocalReplace` queues "replace layer `L` with the file at `P`"
 * for the city's workers (the owner and admins, App Check enforced). The worker's side rides on `worker.hello`
 * (`worker-calls.ts`): a hello that asks (`claimLocal`) is answered with the next item of its computer, already marked `reading`;
 * `worker.localImportFailed` ends an item the worker refused before any archive existed; `worker.archiveReport` names the item it
 * scanned (`localImportId`).
 */
import { z } from 'zod';

import { WORKER_ID_PATTERN } from '../schemas/firestore-ops.js';
import {
    LOCAL_IMPORT_MAX_WAITING,
    LOCAL_IMPORT_WORKER_REASONS,
    localImportIdSchema,
    localImportMachineSchema,
    localImportPathSchema,
    originalSeriesSchema,
} from '../schemas/local-import.js';
import { cityIdSchema } from '../schemas/paths.js';
import { coded, idSchema } from '../schemas/primitives.js';

/** One requested replacement: the layer, the file on the worker's disk, and optionally the computer that must read it. */
const localItemSchema = z.strictObject({
    layerId: idSchema,
    addSheets: idSchema.optional(),
    path: localImportPathSchema,
    machine: localImportMachineSchema.optional(),
});

/** `imagery.queueLocalReplace`: up to the per-city cap, each layer at most once. */
export const imageryQueueLocalReplaceRequestSchema = z.strictObject({
    cityId: cityIdSchema,
    items: z
        .array(localItemSchema)
        .min(1)
        .max(LOCAL_IMPORT_MAX_WAITING)
        .refine((items) => new Set(items.map((item) => item.layerId)).size === items.length, coded('validation.duplicateId')),
});
export const imageryQueueLocalReplaceResponseSchema = z.strictObject({
    items: z.array(z.strictObject({ id: localImportIdSchema, layerId: idSchema })).max(LOCAL_IMPORT_MAX_WAITING),
});

/**
 * `imagery.removeLocalReplace` (live report of 2026-12-07): the owner or an admin removes an item that still waits (`queued`) or that
 * failed, so the layer can be queued again (a waiting item held it: `apiError.imagery.localQueued`). Refused with
 * `apiError.imagery.localUnderWay` once a computer reads it.
 */
export const imageryRemoveLocalReplaceRequestSchema = z.strictObject({ cityId: cityIdSchema, itemId: localImportIdSchema });
export const imageryRemoveLocalReplaceResponseSchema = z.strictObject({ itemId: localImportIdSchema });

/** What `worker.hello` hands a worker that asked for local work: the item, already `reading` for it. */
export const localImportClaimSchema = z.strictObject({
    id: localImportIdSchema,
    layerId: idSchema,
    path: localImportPathSchema,
    originals: originalSeriesSchema.optional(),
});

/** `worker.localImportFailed`: the worker refused the item before it became an archive (the path guard, or the read). */
export const workerLocalImportFailedRequestSchema = z.strictObject({
    cityId: cityIdSchema,
    workerId: z.string().regex(WORKER_ID_PATTERN),
    itemId: localImportIdSchema,
    reason: z.enum(LOCAL_IMPORT_WORKER_REASONS),
});
export const workerLocalImportFailedResponseSchema = z.strictObject({ itemId: localImportIdSchema });

export * from '../schemas/local-import.js';

export type ImageryQueueLocalReplaceRequest = z.infer<typeof imageryQueueLocalReplaceRequestSchema>;
export type LocalImportClaim = z.infer<typeof localImportClaimSchema>;
