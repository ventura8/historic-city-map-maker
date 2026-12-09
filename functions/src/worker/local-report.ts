import '../global-options.js';

import {
    FIRESTORE_PATHS,
    layerDocSchema,
    localImportDocSchema,
    type CallableRequest,
    type LocalImportDoc,
    type LocalImportReason,
} from '@hcm/shared';

import { ApiError } from '../api/api-error.js';
import { importArchive, importable, type ArchiveImportDeps } from '../imagery/archive-import.js';
import type { WorkerCall } from './holder.js';
import { moved } from './local-import.js';

type Report = CallableRequest<'worker.archiveReport'>;

/** What a refused import says on the item; any other refusal is `import-refused` (the logs name its code). */
const REASON_OF: Readonly<Record<string, LocalImportReason>> = {
    'apiError.notFound': 'layer-missing',
    'apiError.layers.busy': 'layer-busy',
};

/** The one series the scan proposes to import, or why there is not exactly one. */
function oneSeries(report: Report): { readonly seriesId: string } | { readonly reason: LocalImportReason } {
    const kept = report.series.filter(importable);
    if (kept.length === 1 && kept[0] !== undefined) {
        return { seriesId: kept[0].seriesId };
    }
    return { reason: kept.length === 0 ? 'no-series' : 'several-series' };
}

/** The item moved on, written outside any transaction (the report's own transaction is over; only this worker moves it now). */
async function write(deps: ArchiveImportDeps, call: WorkerCall, id: string, item: LocalImportDoc): Promise<void> {
    await deps.documents.set(FIRESTORE_PATHS.localImport(call.cityId, id), localImportDocSchema, item);
}

/** What an import ended in: the version's job id, or why there is none. */
type Outcome = { readonly jobId: string } | { readonly reason: LocalImportReason };

/** The refusal's reason on the item, logged with its code; anything else than a refusal is no outcome and is thrown again. */
function refused(deps: ArchiveImportDeps, item: LocalImportDoc, error: unknown): Outcome {
    if (!(error instanceof ApiError)) {
        throw error;
    }
    deps.log.warn('local replacement: the import was refused', { layerId: item.layerId, code: error.code });
    return { reason: REASON_OF[error.code] ?? 'import-refused' };
}

/** The series imported over the item's layer, as the one who queued it (never as the owner confirming rights). */
async function importOver(deps: ArchiveImportDeps, report: Report, item: LocalImportDoc, seriesId: string): Promise<Outcome> {
    const layer = await deps.documents.get(FIRESTORE_PATHS.layer(report.cityId, item.layerId), layerDocSchema);
    if (layer === undefined) {
        return { reason: 'layer-missing' };
    }
    // The layer's own year stands in for the series' (the scan of one file often cannot date it): the version keeps the layer's.
    const choice = { seriesId, include: true, replaces: item.layerId, year: layer.year };
    const request = { cityId: report.cityId, archiveId: report.archiveId, series: [choice] };
    try {
        const answer = await importArchive(deps, request, {
            uid: item.createdBy,
            owner: false,
            expectedVersion: item.originals?.versionId,
        });
        // One series, one job: its id.
        return { jobId: answer.jobs.map((job) => job.jobId).join() };
    } catch (error) {
        return refused(deps, item, error);
    }
}

/** The item the report names, or undefined (none named, or none there). */
async function namedItem(
    deps: ArchiveImportDeps,
    report: Report,
): Promise<{ readonly id: string; readonly item: LocalImportDoc } | undefined> {
    const id = report.localImportId;
    if (id === undefined) {
        return undefined;
    }
    const item = await deps.documents.get(FIRESTORE_PATHS.localImport(report.cityId, id), localImportDocSchema);
    return item === undefined ? undefined : { id, item };
}

/** The item's next fields for an outcome. */
function nextOf(outcome: Outcome): Partial<LocalImportDoc> {
    return 'reason' in outcome ? { state: 'failed', reason: outcome.reason } : { state: 'waiting', jobId: outcome.jobId };
}

/**
 * M20 §23, step 4 (S-A236-HAPPY-IMPORT, S-A236-BAD-IMPORT): the report of a queued replacement imports its one series at once with
 * `replaces: layerId` (§8.9: the layer keeps its id and live credit, the new version waits for the owner's approval), and the item
 * becomes `waiting` with the version's job id. No series or several, a layer deleted or busy meanwhile, or another refusal end it
 * `failed` with the reason. The report itself stays: the owner can still import the archive by hand.
 */
export async function importLocalReplacement(deps: ArchiveImportDeps, report: Report, call: WorkerCall): Promise<void> {
    const named = await namedItem(deps, report);
    if (named === undefined) {
        return;
    }
    const picked = oneSeries(report);
    const outcome = 'reason' in picked ? picked : await importOver(deps, report, named.item, picked.seriesId);
    const next = nextOf(outcome);
    await write(deps, call, named.id, moved(named.item, next, call.uid, deps.clock.now()));
    deps.log.info('local replacement reported', { cityId: call.cityId, itemId: named.id, layerId: named.item.layerId, ...next });
}
