import '../global-options.js';

import {
    FIRESTORE_PATHS,
    JOB_MAX_ATTEMPTS,
    LEASE_SECONDS,
    LOST_HAND_OVER_MS,
    jobDocSchema,
    runsOnPipeline,
    timestampToDate,
    workerDocSchema,
    type CallableRequest,
    type CallableResponse,
    type JobDoc,
    type WorkerDoc,
    type WorkerShare,
} from '@hcm/shared';

import type { VerifiedCaller } from '../api/access.js';
import { defineCallable, type CallableDeps } from '../api/callable.js';
import { omit } from '../api/objects.js';
import { IMAGERY_WRITER } from '../imagery/records.js';
import type { Ports } from '../ports/index.js';
import { archiveHere, archiveOf, copyFor } from './archive-host.js';
import { reviewHolderWaits } from './archive-wait.js';
import { diskWordOf, freeSpaceOf, goneArchivesOf, jobStatesOf, releaseOrphan, withDisk, type DiskWord } from './cleanup.js';
import { activePause, afterCommand, isWorkerPaused, pauseAnswer } from './pause-state.js';
import { filmHere } from './film-host.js';
import { at, leaseOwnerOf, requireGreen, requireWorker, type WorkerCall } from './holder.js';
import { automaticHold, holdBack, pressed, type HoldBack } from './household.js';
import { imageState, paired } from './pairing.js';
import { removalOrder, reportRemoval } from './removal.js';
import { recordShort, roomFor, shortOf } from './room.js';
import { markQuietWait, ownerQuiet } from './quiet-wait.js';
import { profileAnswer, withoutSettled } from './wanted-profile.js';
import { weightFits } from './weight.js';

export type ClaimDeps = Pick<Ports, 'documents' | 'clock' | 'log' | 'jobs'>;

/** How many of the oldest queued local jobs one claim looks at (the rest wait for the next poll). */
const CLAIM_SCAN = 20;

/** What makes a queued job one a worker may take (`docs/research/M7-local-worker.md` §2.4), each rule on its own. */
const CLAIM_RULES: readonly ((job: JobDoc, now: Date) => boolean)[] = [
    (job) => job.status === 'queued' && job.runOn === 'local',
    (job) => job.cancelRequested !== true && runsOnPipeline(job.type),
    (job) => (job.attempt ?? 0) < JOB_MAX_ATTEMPTS,
    // M8 (docs/research/M8-join-interfaces.md §5): a join still waiting for its frames; the dispatcher moves it on.
    (job) => job.waitReason !== 'parts',
    // M20 (docs/research/M20-import-local.md §1.3): an archive series waiting for a later day's share; imagery.tick releases it.
    (job) => job.waitReason !== 'daily',
    (job, now) => [job.dispatchAt, job.retryAt].every((time) => time === undefined || timestampToDate(time) <= now),
    // Pause (the owner's request of 2026-11-13): a job the owner paused waits for Resume.
    (job) => job.paused === undefined,
];

/** The types the worker's pipeline runs, when it named them: an older image leaves a newer type queued for an updated one. */
type Runs = readonly string[] | undefined;

/** The jobs whose stitched film the worker holds (a job waiting for its film goes only to such a worker). */
type Films = readonly string[] | undefined;

/** The local archives the worker holds whole (a series waiting for its sheets' copy goes only to such a worker). */
type Archives = readonly string[] | undefined;

/**
 * The worker's call: the types it runs, its films, (W5) its governor's share, its own page's pause command (recorded with the
 * claim), and (cleanup item 6) its disk and what its last "Free space now" freed.
 */
type Claim = WorkerCall &
    DiskWord & {
        readonly runs: Runs;
        readonly films: Films;
        readonly archives: Archives;
        readonly share?: WorkerShare;
        readonly profileSeen?: string;
        readonly pause?: CallableRequest<'worker.claim'>['pause'];
    };

/** True when the worker's pipeline runs `type` (an older worker that named none runs every type). */
function runsHere(runs: Runs, type: string): boolean {
    return runs === undefined || runs.includes(type);
}

/**
 * Finding of 2026-11-14 (1923 plan-ghid): a computer that lost a run of the job takes it again only once the owner's other computers
 * had `LOST_HAND_OVER_MS` to take it (since it was queued again), so the one that keeps stopping on it is not the only one tried.
 */
function handedOver(job: JobDoc, now: Date, workerId: string): boolean {
    const lostHere = (job.lostOn ?? []).includes(workerId);
    return !lostHere || now.getTime() - timestampToDate(job.updatedAt).getTime() >= LOST_HAND_OVER_MS;
}

function claimable(
    job: JobDoc | undefined,
    now: Date,
    call: Pick<Claim, 'runs' | 'films' | 'archives' | 'workerId' | 'disk' | 'share'>,
    jobId: string,
): job is JobDoc {
    return job !== undefined && CLAIM_RULES.every((rule) => rule(job, now)) && takesHere(job, now, call, jobId);
}

/** A job steered to a specific computer (`waitHost` with `waitReason !== 'archive-holder'`) is claimed only by that computer. */
function hostFits(job: JobDoc, workerId: string): boolean {
    return job.waitHost === undefined || job.waitReason === 'archive-holder' || job.waitHost === workerId;
}

/** Whether this worker is allowed to take the job (steered host and lost-handover window). */
function workerMayTake(job: JobDoc, now: Date, workerId: string): boolean {
    return hostFits(job, workerId) && handedOver(job, now, workerId);
}

/**
 * What the claiming worker itself decides: the computers that lost it, the types it runs, the films and archives it holds, its disk,
 * and the job's weight against its share (`weight.ts`).
 */
function takesHere(
    job: JobDoc,
    now: Date,
    call: Pick<Claim, 'runs' | 'films' | 'archives' | 'workerId' | 'disk' | 'share'>,
    jobId: string,
): boolean {
    return (
        workerMayTake(job, now, call.workerId) &&
        runsHere(call.runs, job.type) &&
        filmHere(job, jobId, call.films) &&
        archiveHere(job, call.archives) &&
        suits(job, call)
    );
}

/**
 * 2026-12-07: a computer its governor holds back (its person at it, heat, battery: `pressed`) takes no archive series whose scanned
 * maps another computer holds. It would wait for their copy and hand the series back once paused, so the series went back to
 * `archive-copy` again and again while the holder kept sending copies; the holder, or a calm computer, runs it instead.
 */
function calmForArchive(job: JobDoc, call: Pick<Claim, 'archives' | 'share'>): boolean {
    const archive = archiveOf(job);
    return archive === undefined || (call.archives ?? []).includes(archive) || !pressed(call.share);
}

/** The computer's room and its share: the job's disk need and its weight. */
function suits(job: JobDoc, call: Pick<Claim, 'disk' | 'share' | 'archives'>): boolean {
    return roomFor(job, call.disk) && weightFits(job, call.share) && calmForArchive(job, call);
}

/** The job as the worker takes it: `starting`, one more attempt, leased to the worker, no Cloud Run machine. */
function claimed(job: JobDoc, call: WorkerCall, now: Date): JobDoc {
    return {
        ...omit(job, ['machine', 'waitReason', 'waitHost', 'executionName', 'workerOverdueAt', 'releaseRequested']),
        status: 'starting',
        attempt: (job.attempt ?? 0) + 1,
        dispatchAt: at(now),
        lease: { owner: leaseOwnerOf(call.workerId), until: at(new Date(now.getTime() + LEASE_SECONDS * 1000)) },
        worker: { id: call.workerId, uid: call.uid, claimedAt: at(now) },
        updatedBy: IMAGERY_WRITER,
        updatedAt: at(now),
    };
}

/** The worker's document as last seen now: busy with `jobId`, or idle; its share and its disk as the claim said them. */
function seen(
    worker: WorkerDoc,
    call: WorkerCall & DiskWord & { readonly share?: WorkerShare; readonly profileSeen?: string },
    now: Date,
    jobId?: string,
): WorkerDoc {
    const state = jobId === undefined ? { state: 'idle' as const } : { state: 'busy' as const, jobId };
    const share = call.share === undefined ? {} : { share: call.share };
    const previous = withoutSettled(omit(worker, ['jobId', 'autoHold', 'share', 'roomShort']), call.profileSeen);
    const base = { ...previous, ...share, ...state, lastSeenAt: at(now), updatedBy: call.uid, updatedAt: at(now) };
    return withDisk(base, call, now);
}

/** The first of the city's claimable jobs this worker takes, or null. */
async function takeFirst(deps: ClaimDeps, call: Claim, now: Date): Promise<string | null> {
    const queued = await queuedJobs(deps, call);
    for (const jobId of queued.filter((job) => claimable(job.data, now, call, job.id)).map((job) => job.id)) {
        if (await take(deps, call, jobId, now)) {
            return jobId;
        }
    }
    await sayWhyNone(deps, call, queued, now);
    return null;
}

/**
 * Why this computer took none: (2026-12-02) a job left only for its disk is said on the worker's document (`room.ts`); (2026-12-03)
 * the heavy jobs a computer on the owner's Quiet left say whether every computer is on Quiet (`quiet-wait.ts`).
 */
async function sayWhyNone(
    deps: ClaimDeps,
    call: Claim,
    queued: readonly { readonly id: string; readonly data: JobDoc }[],
    now: Date,
): Promise<void> {
    const short = shortOf(
        queued.filter((job) => claimable(job.data, now, omit(call, ['disk']), job.id)),
        call.disk,
    );
    if (short !== undefined) {
        await recordShort(deps, call, short, now);
    }
    if (ownerQuiet(call.share)) {
        await markQuietWait(
            deps,
            call,
            queued.filter((job) => claimable(job.data, now, omit(call, ['share']), job.id)),
            now,
        );
    }
}

/**
 * Takes `jobId` for the worker in one transaction, if it is still claimable; false when another worker or event came first.
 * Only a worker the image check let through gets here: its document says `outdated: false` (live 2026-11-14, lesson 708: a
 * hello against a function instance's minute-old installed image left `outdated: true`, and the admin said "no jobs until it
 * updates itself" while the computer took job after job).
 */
function take(deps: ClaimDeps, call: Claim, jobId: string, now: Date): Promise<boolean> {
    const path = FIRESTORE_PATHS.job(call.cityId, jobId);
    return deps.documents.transaction(async (transaction) => {
        const job = await transaction.get(path, jobDocSchema);
        const worker = await requireWorker(transaction, call);
        if (isWorkerPaused(worker, now) || !claimable(job, now, call, jobId)) {
            return false;
        }
        await transaction.set(path, jobDocSchema, claimed(job, call, now));
        await transaction.set(FIRESTORE_PATHS.worker(call.cityId, call.workerId), workerDocSchema, {
            ...seen(worker, call, now, jobId),
            outdated: false,
            ...filmsOf(call.films),
        });
        return true;
    });
}

/** The oldest queued local jobs of the city, oldest first (index `jobs`: `runOn`, `status`, `createdAt`). */
async function queuedJobs(deps: ClaimDeps, call: Claim): Promise<{ readonly id: string; readonly data: JobDoc }[]> {
    const found = await deps.documents.query(FIRESTORE_PATHS.jobs(call.cityId), jobDocSchema, {
        where: [
            ['runOn', '==', 'local'],
            ['status', '==', 'queued'],
        ],
        orderBy: ['createdAt', 'asc'],
        limit: CLAIM_SCAN,
    });
    return found.documents.map((job) => ({ id: job.id, data: job.data }));
}

/**
 * `worker.claim` (`docs/research/M7-local-worker.md` §1.2, §2.4; S-A62-HAPPY-CLAIM): the oldest due queued job of the city
 * chosen for the owner's computer, taken in one transaction (`starting`, its attempt counted, the lease and `worker`
 * naming this worker, no Cloud Run machine or wait), or none, of the types the worker said its pipeline runs (an older image
 * leaves a newer type queued; 2026-11-09); either way the worker is seen now. M20 (2026-11-13): a worker that holds an archive
 * whole is first given a series another worker waits for (`copy`), to send its sheets (`archive-host.ts`). Finding 67: a paired
 * worker whose image is no longer the installed pipeline's takes nothing (`outdated`) until the owner runs the new command.
 * W5 (household computers, `household.ts`): the claim records the computer's share; a computer paused in the admin's list
 * takes nothing (`paused`), and one whose person is busy leaves the job to a calm computer of the city (`yielded`); Remove this
 * computer is answered `remove` instead of a job, and the worker's word on it is a claim with `removal` (`removal.ts`).
 * Pause (2026-11-13): the computer's own page's `pause` command is recorded first (an expired pause dropped); a paused worker is
 * answered `paused` with who, when and until when (`pause`); a job the owner paused is taken by nobody.
 * Resilience (2026-11-14, `cleanup.ts`): the job this worker's document says it runs, still in its run, was orphaned by a power cut
 * or a crash of this computer (it claims only when it runs nothing) and is queued again with its attempt given back; a disk below
 * the worker's floor takes no job (`lowDisk`), and a job whose recorded need (`diskNeedBytes`) the disk cannot hold is left to
 * another computer (`room.ts`: `roomShort` on the worker's document); the held jobs' states (`jobStates`) and the admin's "Free space now" (`freeSpace`)
 * come with the answer.
 */
async function workerClaim(
    deps: ClaimDeps,
    caller: VerifiedCaller,
    request: CallableRequest<'worker.claim'>,
): Promise<CallableResponse<'worker.claim'>> {
    const call = { cityId: request.cityId, workerId: request.workerId, uid: caller.uid };
    // W5: the worker's word on its removal is taken whatever the guard says (removal.ts).
    if (request.removal !== undefined) {
        return reportRemoval(deps, call, request.removal);
    }
    await requireGreen(deps.documents);
    const claim: Claim = {
        ...call,
        runs: request.types,
        films: request.films,
        archives: request.archives,
        ...(request.share === undefined ? {} : { share: request.share }),
        ...(request.pause === undefined ? {} : { pause: request.pause }),
        ...(request.profileSeen === undefined ? {} : { profileSeen: request.profileSeen }),
        ...diskWordOf(request),
    };
    logCommand(deps, call, request.pause);
    return claimFor(deps, caller, claim, request);
}

/**
 * The claim of a worker in good standing: its own orphan released first (P1-3), then the removal's order, else a job, else why
 * none; with (cleanup items 1 and 6) the held jobs' states and the admin's "Free space now", and the deleted archives it holds.
 */
async function claimFor(
    deps: ClaimDeps,
    caller: VerifiedCaller,
    claim: Claim,
    said: Pick<CallableRequest<'worker.claim'>, 'archives' | 'held' | 'shares'>,
): Promise<CallableResponse<'worker.claim'>> {
    const now = deps.clock.now();
    // Pause: the computer's own page's command first, an expired pause dropped (`pause-state.ts`).
    const worker = await requireWorker(deps.documents, claim);
    await releaseOrphan(deps, claim, worker, now);
    // M20 §22: a worker that shares from its own thread (`shares`) is never asked for a copy with its claim.
    const answer = await answerFor(deps, caller, { claim, worker, now }, said.shares === true ? undefined : said.archives);
    const states = await jobStatesOf(deps, claim.cityId, said.held);
    return {
        ...answer,
        ...profileAnswer(worker, claim.profileSeen),
        ...freeSpaceOf(seen(worker, claim, now)),
        ...states,
        ...(await goneArchivesOf(deps, claim.cityId, said)),
    };
}

/** The removal's order, else a job, else why none; the worker is seen now either way. */
async function answerFor(
    deps: ClaimDeps,
    caller: VerifiedCaller,
    { claim, worker, now }: { readonly claim: Claim; readonly worker: WorkerDoc; readonly now: Date },
    archives: readonly string[] | undefined,
): Promise<CallableResponse<'worker.claim'>> {
    const { outdated } = await imageState(deps, caller, claim.cityId, worker.image);
    const decision = await recordClaim(deps, claim, now, outdated);
    const order = removalOrder(decision.worker);
    if (order !== undefined) {
        return order;
    }
    if (outdated || decision.held !== null) {
        return withPause(noJob(deps, claim, outdated, decision.held), decision.worker, now);
    }
    await reviewHolderWaits(deps, claim.cityId, now);
    return (await offerCopy(deps, claim, archives)) ?? (await claimJob(deps, claim, now));
}

/** Decide and record the heartbeat against the current pause so a concurrent Resume survives. */
function recordClaim(deps: ClaimDeps, claim: Claim, now: Date, outdated: boolean): Promise<{ worker: WorkerDoc; held: HoldBack | null }> {
    return deps.documents.transaction(async (transaction) => {
        const current = afterCommand(await requireWorker(transaction, claim), claim.pause, now);
        const worker = seen(current, claim, now);
        const held = outdated ? null : await holdBack(deps.documents, claim, worker, now);
        const films = held === null && !outdated ? filmsOf(claim.films) : {};
        const next = { ...worker, outdated, ...films, ...automaticHold(held === 'yielded', claim.share) };
        await transaction.set(FIRESTORE_PATHS.worker(claim.cityId, claim.workerId), workerDocSchema, next);
        return { worker: next, held };
    });
}

/** The computer's own page paused or resumed it: said in the log with the worker's ids. */
function logCommand(deps: ClaimDeps, call: WorkerCall, command: CallableRequest<'worker.claim'>['pause']): void {
    if (command !== undefined) {
        deps.log.info(`worker ${command.action}d from its own page`, { cityId: call.cityId, workerId: call.workerId, ...command });
    }
}

/** The films the claim named, kept on the worker's document (a hand-back asks who holds a film); none kept when it named none. */
function filmsOf(films: Films): Pick<WorkerDoc, 'films'> {
    return films === undefined ? {} : { films: [...films] };
}

/** M20: a series another worker waits for, when this worker holds its archive whole; the worker is seen now. */
async function offerCopy(
    deps: ClaimDeps,
    call: WorkerCall,
    archives: readonly string[] | undefined,
): Promise<CallableResponse<'worker.claim'> | undefined> {
    const copy = await copyFor(deps, call.cityId, archives);
    if (copy === undefined) {
        return undefined;
    }
    deps.log.info('worker asked to copy an archive series', { cityId: call.cityId, workerId: call.workerId, ...copy });
    return { job: null, copy };
}

/** The first claimable job taken, or none; the worker is seen now either way. */
async function claimJob(deps: ClaimDeps, call: Claim, now: Date): Promise<CallableResponse<'worker.claim'>> {
    const jobId = await takeFirst(deps, call, now);
    if (jobId !== null) {
        deps.log.info('worker claimed a job', { cityId: call.cityId, workerId: call.workerId, jobId });
        return { job: { jobId } };
    }
    return { job: null };
}

/** The answer of a claim that took no job: held back (paused, yielded), outdated, or nothing to do. */
function noJob(deps: ClaimDeps, claim: Claim, outdated: boolean, held: HoldBack | null): CallableResponse<'worker.claim'> {
    if (held !== null) {
        const reason = automaticHold(held === 'yielded', claim.share).autoHold ?? held;
        deps.log.info('worker holds back', { cityId: claim.cityId, workerId: claim.workerId, why: held, reason, ...claim.disk });
        return { job: null, [held]: true };
    }
    return outdated ? { job: null, outdated } : { job: null };
}

/** A paused worker's answer also says who paused it, when and until when (`pause`), which its governor mirrors. */
function withPause(answer: CallableResponse<'worker.claim'>, worker: WorkerDoc, now: Date): CallableResponse<'worker.claim'> {
    const paused = activePause(worker, now);
    return paused === undefined ? answer : { ...answer, pause: pauseAnswer(paused) };
}

/** The `worker-claim` callable. */
export function claimFunction(getDeps: () => ClaimDeps & CallableDeps) {
    return defineCallable('worker.claim', paired(workerClaim), getDeps);
}
