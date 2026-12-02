/**
 * M25: a Landsat scene's report (`landsat-report.ts`) as a chunk of its own, after `recalibrate/lazy-recalibrate.ts`: fetched only on a Landsat version's
 * page, so the version's page chunk (`approval-map`) keeps its budget.
 */
import type { LandsatReport } from '@hcm/shared';
import type { TemplateResult } from 'lit';

import type { ImageryContext } from './context.js';
import type { landsatText } from './landsat-report.js';
import { chunkLoader, chunkTemplate, type ChunkLoader } from './orders/lazy-card.js';

export interface LandsatReportChunk {
    readonly landsatText: typeof landsatText;
}

export const LANDSAT_REPORT_CHUNK: ChunkLoader<LandsatReportChunk> = chunkLoader(async () => import('./landsat-report.js'));

/** The report of a Landsat scene, once its chunk is in (a loading line before). */
export function lazyLandsat(
    context: ImageryContext,
    report: LandsatReport,
    chunk: ChunkLoader<LandsatReportChunk> = LANDSAT_REPORT_CHUNK,
): TemplateResult {
    return chunkTemplate(context, chunk, (loaded) => loaded.landsatText(context.locale, report));
}
