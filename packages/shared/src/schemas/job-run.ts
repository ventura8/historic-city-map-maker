/** Job fields about the computers that ran it (`jobDocSchema` in `firestore-ops.ts`, kept here for its 400-line limit). */
import { z } from 'zod';

/** `WORKER_ID_PATTERN` of `firestore-ops.ts` (no import back into it: a cycle). */
const WORKER_PATTERN = /^w-[0-9a-f]{16}$/;

export const jobRunFields = {
    /**
     * P0-1 (2026-11-14): how many lost local runs (the computer stopped: a power cut or a crash) gave their attempt back
     * (`LOST_RUN_REFUNDS` at most; then a lost run counts as any other attempt).
     */
    lostRuns: z.number().int().min(0).max(10).optional(),
    /**
     * Finding of 2026-11-14 (1923 plan-ghid): the computers whose runs of this job were lost, oldest first. A computer that lost it
     * waits `LOST_HAND_OVER_MS` before it takes it again, so another computer of the owner's takes it first.
     */
    lostOn: z.array(z.string().regex(WORKER_PATTERN)).max(10).optional(),
    /**
     * 2026-12-02 (join jn-mx0y3mkc): the scratch disk the job needs, as a run that found too little room estimated it (the join's room
     * estimate, an import's canvas); a computer whose free disk is below this plus `DISK_NEED_MARGIN_BYTES` does not claim it
     * (`functions/src/worker/room.ts`).
     */
    diskNeedBytes: z.number().int().min(0).optional(),
};
