import '../global-options.js';

import {
    FIRESTORE_PATHS,
    archiveDocSchema,
    archiveIssueSchema,
    type ArchiveDoc,
    type CallableRequest,
    type CallableResponse,
} from '@hcm/shared';

import type { VerifiedCaller } from '../api/access.js';
import { ApiError } from '../api/api-error.js';
import { defineCallable, type CallableDeps } from '../api/callable.js';
import type { Ports } from '../ports/index.js';
import { requireCity } from './records.js';

/**
 * `imagery.deleteArchive` (an editor or the city's owner; the owner's request of 2026-12-03: a duplicate scan of an archive could not
 * be removed, so it could be imported twice): a scanned archive none of whose series was imported goes, its report
 * (`cities/{c}/archives/{a}`) and its sample of skipped files (`issues`). Refused with `apiError.imagery.archiveInUse` while the
 * report names an imported series, or a version of the city still names the archive (its job made it): a layer, a version or a job is never
 * touched. The report is read again and deleted in a transaction, so an import clicked meanwhile is never lost under it. The
 * computer that holds the archive removes its folder `/work/import/<id>/` at its next hourly cleanup, when `worker.claim` answers
 * the archive as gone (`goneArchives`, `functions/src/worker/cleanup.ts`).
 */
type Request = CallableRequest<'imagery.deleteArchive'>;

export type DeleteArchiveDeps = Pick<Ports, 'documents' | 'log'>;

/**
 * `apiError.imagery.archiveInUse` when a version of the city names the archive. Every archive job makes its version with it
 * (`createWork`); a job's `params` are exempt from indexing (lesson 557), so the versions are what is counted.
 */
async function refuseUsed(deps: DeleteArchiveDeps, request: Request): Promise<void> {
    const where = [['source.archiveId', '==', request.archiveId]] as const;
    const versions = await deps.documents.count(FIRESTORE_PATHS.layerVersions(request.cityId), where);
    if (versions > 0) {
        deps.log.info('archive kept: in use', { cityId: request.cityId, archiveId: request.archiveId, versions });
        throw new ApiError('apiError.imagery.archiveInUse');
    }
}

/** True once the report names an imported series (`imagery.archiveImport` stamps it and records the series' jobs). */
function imported(archive: ArchiveDoc): boolean {
    return archive.importedAt !== undefined || Object.keys(archive.jobs ?? {}).length > 0;
}

/** The report, read again and deleted in one transaction; `apiError.notFound` when gone, `archiveInUse` once imported. */
async function deleteReport(deps: DeleteArchiveDeps, request: Request): Promise<void> {
    const path = FIRESTORE_PATHS.archive(request.cityId, request.archiveId);
    await deps.documents.transaction(async (transaction) => {
        const archive = await transaction.get(path, archiveDocSchema);
        if (archive === undefined) {
            throw new ApiError('apiError.notFound');
        }
        if (imported(archive)) {
            throw new ApiError('apiError.imagery.archiveInUse');
        }
        await transaction.delete(path);
    });
}

async function deleteArchive(
    deps: DeleteArchiveDeps,
    caller: VerifiedCaller,
    request: Request,
): Promise<CallableResponse<'imagery.deleteArchive'>> {
    await requireCity(deps.documents, request.cityId);
    await refuseUsed(deps, request);
    await deleteReport(deps, request);
    const issues = await deps.documents.query(FIRESTORE_PATHS.archiveIssues(request.cityId, request.archiveId), archiveIssueSchema);
    await Promise.all(issues.documents.map((issue) => deps.documents.delete(issue.path)));
    deps.log.info('archive deleted', {
        uid: caller.uid,
        cityId: request.cityId,
        archiveId: request.archiveId,
        issues: issues.documents.length,
    });
    return { archiveId: request.archiveId };
}

/** The `imagery-deleteArchive` callable. */
export function deleteArchiveFunction(getDeps: () => DeleteArchiveDeps & CallableDeps) {
    return defineCallable('imagery.deleteArchive', deleteArchive, getDeps);
}
