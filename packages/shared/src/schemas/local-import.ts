/**
 * M20 §23 (`docs/research/M20-import-local.md` §23): replace a layer from a file on the worker's own disk. The owner or an admin
 * queues "replace layer `L` with the file at `P`" (`imagery.queueLocalReplace`); each request is one
 * `cities/{city}/localImports/{item}`, written only by the server and read by the city's staff. A worker claims the next item of
 * its computer, reads the file only inside the folders its owner allowed on that computer (the path is a request, never a
 * permission: §23's security note), scans it as an archive and reports; the server then imports its one series with `replaces`.
 */
import { z } from 'zod';

import { timestampSchema, uidSchema } from './firestore-common.js';
import { WORKER_ID_PATTERN } from './firestore-ops.js';
import { ARCHIVE_ID_PATTERN, SERIES_ID_PATTERN } from './imagery-archive.js';
import { coded, idSchema, plainText } from './primitives.js';
import { WORKER_HOST_PATTERN } from './worker.js';

/** At most this many items wait (queued or reading) per city: `apiError.imagery.localQueueFull` beyond. */
export const LOCAL_IMPORT_MAX_WAITING = 50;
/** A path names a file on the worker's computer, or `archive.zip:entry` (an entry, or a folder of entries ending in `/`). */
export const LOCAL_IMPORT_PATH_MAX = 1024;
/** An item's id: `li-`, the queue time in base 36 and the layer id's head (`jobIdFor`'s shape). */
export const LOCAL_IMPORT_ID_PATTERN = /^li-[0-9a-z]+-[A-Za-z0-9_-]{1,40}$/;

/**
 * An item's life: `queued` (waits for its computer), `reading` (a worker claimed it and checks the path), `scanned` (its archive
 * was reported), `waiting` (its version was made and waits for the owner's points or approval), `failed` (`reason` says why).
 */
export const LOCAL_IMPORT_STATES = ['queued', 'reading', 'scanned', 'waiting', 'failed'] as const;

/**
 * Why an item failed. The worker's: a `..` part (`path-parent`), a relative path (`path-relative`), a place outside the allowed
 * folders once every symlink is followed (`outside-folders`), a device, socket, FIFO or folder (`not-a-file`), nothing there
 * (`missing`), no permission to read (`unreadable`), bytes that are neither a picture (JPEG, TIFF, PNG) nor a zip (`wrong-type`),
 * a zip entry that is not there or not safe (`zip-entry`), a scan that broke (`scan-failed`). The server's: the scan found no
 * series to import (`no-series`) or several (`several-series`), the layer was deleted (`layer-missing`) or got busy meanwhile
 * (`layer-busy`), or the import refused for another reason, such as the budget guard (`import-refused`; the logs name it).
 */
export const LOCAL_IMPORT_REASONS = [
    'path-parent',
    'path-relative',
    'outside-folders',
    'not-a-file',
    'missing',
    'unreadable',
    'sheet-conflict',
    'originals-missing',
    'wrong-type',
    'zip-entry',
    'scan-failed',
    'no-series',
    'several-series',
    'layer-missing',
    'layer-busy',
    'import-refused',
] as const;

/** The reasons a worker sends with `worker.localImportFailed` (the server's own are never the worker's to say). */
export const LOCAL_IMPORT_WORKER_REASONS = [
    'path-parent',
    'path-relative',
    'outside-folders',
    'not-a-file',
    'missing',
    'unreadable',
    'sheet-conflict',
    'originals-missing',
    'wrong-type',
    'zip-entry',
    'scan-failed',
] as const satisfies readonly (typeof LOCAL_IMPORT_REASONS)[number][];

/** Control characters never belong in a path; the worker refuses everything else it does not like itself. */
/** True when no character is a control character (below U+0020, or DEL). */
function printable(text: string): boolean {
    for (let index = 0; index < text.length; index += 1) {
        const code = text.charCodeAt(index);
        if (code < 0x20 || code === 0x7f) {
            return false;
        }
    }
    return true;
}

export const localImportPathSchema = plainText(LOCAL_IMPORT_PATH_MAX).refine(printable, coded('validation.value'));
export const localImportIdSchema = z.string().regex(LOCAL_IMPORT_ID_PATTERN);
/** A computer's name as its starter reports it (`worker.hello`'s `host.name`), compared without case. */
export const localImportMachineSchema = z.string().regex(WORKER_HOST_PATTERN);

/** The verified source series and the worker holding its originals. */
export const originalSeriesSchema = z.strictObject({
    versionId: idSchema,
    archiveId: z.string().regex(ARCHIVE_ID_PATTERN),
    seriesId: z.string().regex(SERIES_ID_PATTERN),
    workerId: z.string().regex(WORKER_ID_PATTERN),
});

/** `cities/{city}/localImports/{item}`: one queued replacement, written by the server only. */
export const localImportDocSchema = z.strictObject({
    layerId: idSchema,
    originals: originalSeriesSchema.optional(),
    path: localImportPathSchema,
    /** The computer that must read it; any of the city's workers when absent. */
    machine: localImportMachineSchema.optional(),
    state: z.enum(LOCAL_IMPORT_STATES),
    reason: z.enum(LOCAL_IMPORT_REASONS).optional(),
    /** The worker that claimed it. */
    workerId: z.string().regex(WORKER_ID_PATTERN).optional(),
    /** The archive its file became, once reported. */
    archiveId: z.string().regex(ARCHIVE_ID_PATTERN).optional(),
    /** The version (its job id) that waits for approval. */
    jobId: idSchema.optional(),
    createdBy: uidSchema,
    createdAt: timestampSchema,
    updatedBy: uidSchema,
    updatedAt: timestampSchema,
});

export type LocalImportDoc = z.infer<typeof localImportDocSchema>;
export type LocalImportState = (typeof LOCAL_IMPORT_STATES)[number];
export type LocalImportReason = (typeof LOCAL_IMPORT_REASONS)[number];

/** The states that still wait for a worker: they count against {@link LOCAL_IMPORT_MAX_WAITING} and hold their layer. */
export const LOCAL_IMPORT_PENDING: ReadonlySet<LocalImportState> = new Set(['queued', 'reading', 'scanned']);
