/**
 * A job's weight and the computers that may take a heavy one (the owner, 2026-12-02: "only use pc for light work. let vhs restorer
 * cook"; `docs/research/M7-local-worker.md` → *Light work only*).
 *
 * A heavy job holds a computer's memory, processor or graphics card for long: a join (`layer-join`), an import (`usgs-import`,
 * `geotiff-import`, `archive-series`: big scans, the matcher on the graphics card or the local AI), a re-georeference (`regeoref`:
 * the matcher and a warp), or any job whose recorded disk need is over `HEAVY_DISK_BYTES`. The rest is light: removing a layer,
 * republishing, tiles of a small version. A computer the owner set to Quiet, or one that holds back for Windows' memory
 * (`host-memory`), takes only light jobs and leaves the heavy ones to other computers. Auto's own quiet (its person works, other
 * programs, heat) does not: that is the household's yield (`household.ts`), and a lone busy computer still takes the job. A computer
 * whose claim says no share (an older worker) takes anything, as before.
 */
import type { JobDoc, WorkerShare } from '@hcm/shared';

export type JobWeight = 'light' | 'heavy';

/** The job types that are heavy whatever their size. */
const HEAVY_JOB_TYPES: ReadonlySet<JobDoc['type']> = new Set<JobDoc['type']>([
    'layer-join',
    'sentinel-import',
    'usgs-import',
    'geotiff-import',
    'archive-series',
    'regeoref',
]);

/** A recorded disk need over this makes any job heavy (a version's tiles of a whole-city layer). */
export const HEAVY_DISK_BYTES = 4_000_000_000;

export function jobWeight(job: Pick<JobDoc, 'type' | 'diskNeedBytes'>): JobWeight {
    return HEAVY_JOB_TYPES.has(job.type) || (job.diskNeedBytes ?? 0) > HEAVY_DISK_BYTES ? 'heavy' : 'light';
}

/** True when the claiming computer takes only light jobs now: the owner's Quiet, or held back for Windows' memory. */
export function lightOnly(share: WorkerShare | undefined): boolean {
    return share !== undefined && ((share.profile === 'quiet' && share.why === 'owner') || share.why === 'host-memory');
}

/** True when the job's weight suits the claiming computer. */
export function weightFits(job: Pick<JobDoc, 'type' | 'diskNeedBytes'>, share: WorkerShare | undefined): boolean {
    return !lightOnly(share) || jobWeight(job) === 'light';
}
