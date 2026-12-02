/**
 * M20 §23 (`docs/research/M20-import-local.md`): `worker.step` for an archive series' sheets. A run lists and reads the sheets of its
 * own version and of the version it renders them from (`params.sheetsFrom`), and writes its own version's sheets alone, stamped
 * `system:pipeline` at the server's time and checked against `versionSheetDocSchema`.
 */
import { validate, versionSheetDocSchema, type CallableResponse } from '@hcm/shared';

import { ApiError } from '../api/api-error.js';
import type { Ports } from '../ports/index.js';
import { isOwnSheet, isSheetCollection, type JobScope } from './allow-list.js';
import { storable } from './fields.js';
import { PIPELINE_WRITER, at } from './holder.js';

type Response = CallableResponse<'worker.step'>;
type SheetDeps = Pick<Ports, 'documents' | 'clock'>;

/** True when `path` is a sheet the run may write. */
export function isSheetPath(scope: JobScope, path: string): boolean {
    return isOwnSheet(scope, path);
}

/** The ids of a sheet collection the run reads, in order; undefined when `collection` is not one. */
export async function sheetIds(deps: SheetDeps, scope: JobScope, collection: string): Promise<Response | undefined> {
    if (!isSheetCollection(scope, collection)) {
        return undefined;
    }
    const found = await deps.documents.query(collection, versionSheetDocSchema);
    return { ids: [...found.documents, ...found.invalid].map((sheet) => sheet.id).sort((a, b) => a.localeCompare(b)) };
}

/** `create {path, data}` of the run's own sheet: written whole (a run again writes it again), refused when it fails its schema. */
export async function createSheet(deps: SheetDeps, path: string, data: Readonly<Record<string, unknown>>): Promise<Response> {
    const result = storable(data)
        ? validate(versionSheetDocSchema, { ...data, updatedBy: PIPELINE_WRITER, updatedAt: at(deps.clock.now()) })
        : undefined;
    if (result?.ok !== true) {
        throw new ApiError(
            'apiError.invalidRequest',
            undefined,
            result?.ok === false ? result.issues : [{ path: 'data', code: 'validation.value' }],
        );
    }
    await deps.documents.set(path, versionSheetDocSchema, result.value);
    return { created: true };
}
