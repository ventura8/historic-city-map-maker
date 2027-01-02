/**
 * The Functions emulator's worker cap (`e2e/support/emulator-pool.ts`) over a stand-in of firebase-tools' `RuntimeWorkerPool`:
 * one worker per trigger, kept until something stops it, as the emulator's own pool does.
 */
import { describe, expect, it } from 'vitest';

import {
    capWorkerPool,
    DEFAULT_MAX_WORKERS,
    FINISHED,
    FINISHING,
    handIdleWorkersOn,
    IDLE,
    isEventTrigger,
    leastRecentlyUsedIdle,
    maxWorkersOf,
    trim,
    type PoolPrototype,
    type PoolWorker,
    type WaitedWorker,
} from '../support/emulator-pool.js';

interface StandInWorker extends PoolWorker {
    readonly trigger: string;
    killed: number;
}

function standInWorker(trigger: string, state = IDLE): StandInWorker {
    const worker: StandInWorker = {
        trigger,
        state,
        killed: 0,
        runtime: {
            process: {
                kill: () => {
                    worker.killed += 1;
                    return true;
                },
            },
        },
    };
    return worker;
}

/** A pool as firebase-tools keeps it: a worker list per trigger; a new class each time, so each test wraps its own prototype. */
function standInPool() {
    class Pool implements PoolPrototype {
        readonly workers = new Map<string, PoolWorker[]>();

        /** The emulator passes the trigger's definition; a name stands for a callable's here. */
        addWorker(...args: unknown[]): PoolWorker {
            const [definition] = args;
            const trigger = isEventTrigger(definition) ? (definition as { readonly id: string }).id : String(definition);
            const worker = standInWorker(trigger);
            this.workers.set(trigger, [...(this.workers.get(trigger) ?? []), worker]);
            return worker;
        }

        /** The emulator also passes the runtime (`nodejs24`); one runtime here. */
        getIdleWorker(...args: unknown[]): PoolWorker | undefined {
            return (this.workers.get(String(args[0])) ?? []).find((worker) => worker.state === IDLE);
        }
    }
    return { Pool };
}

function liveTriggers(pool: { readonly workers: Map<string, PoolWorker[]> }): string[] {
    return [...pool.workers.values()]
        .flat()
        .filter((worker) => worker.state !== FINISHING && worker.state !== FINISHED)
        .map((worker) => (worker as StandInWorker).trigger);
}

describe("the Functions emulator's worker cap", () => {
    it('happyPath_aNewWorkerPastTheCapStopsTheLeastRecentlyUsedIdleOne', () => {
        const { Pool } = standInPool();
        capWorkerPool(Pool.prototype, 2);
        const pool = new Pool();
        // As the emulator does, each new worker is handed the call it was added for.
        const first = pool.addWorker('admin-session') as StandInWorker;
        pool.getIdleWorker('admin-session', 'nodejs24');
        pool.addWorker('worker-claim');
        pool.getIdleWorker('worker-claim', 'nodejs24');
        // admin-session is called again: worker-claim is now the one used longest ago.
        expect(pool.getIdleWorker('admin-session', 'nodejs24')).toBe(first);
        pool.addWorker('photos-list');

        expect(liveTriggers(pool)).toEqual(['admin-session', 'photos-list']);
        const stopped = pool.workers.get('worker-claim')?.[0] as StandInWorker;
        expect(stopped.state).toBe(FINISHING);
        expect(stopped.killed).toBe(1);
        expect(first.killed).toBe(0);
    });

    it('badPath_aBusyWorkerIsNeverStoppedSoThePoolMayStayAboveTheCap', () => {
        const { Pool } = standInPool();
        capWorkerPool(Pool.prototype, 1);
        const pool = new Pool();
        const busy = pool.addWorker('export-build');
        busy.state = 'BUSY';
        const second = pool.addWorker('imagery-tick');
        second.state = 'BUSY';
        const fresh = pool.addWorker('worker-hello') as StandInWorker;

        // The new worker is idle but not handed its call yet: stopped there, the call would find no worker and its event
        // would be lost (lesson 813). It stays, with the busy ones; once it has served, it may go.
        expect(liveTriggers(pool)).toEqual(['export-build', 'imagery-tick', 'worker-hello']);
        expect(fresh.killed).toBe(0);
        expect(trim(pool, 1)).toBe(0);
        expect(leastRecentlyUsedIdle([busy, second])).toBeUndefined();
        expect(pool.getIdleWorker('worker-hello', 'nodejs24')).toBe(fresh);
        expect(trim(pool, 1)).toBe(1);
        expect(fresh.state).toBe(FINISHING);
    });

    it('happyPath_wrappingTwiceChangesOnlyTheCapAndAFinishedWorkerDoesNotCount', () => {
        const { Pool } = standInPool();
        capWorkerPool(Pool.prototype, 1);
        capWorkerPool(Pool.prototype, 3);
        // Wrapped once: the second call only moves the cap the wrapper reads.
        expect((Pool.prototype as { hcmCapped?: { max: number } }).hcmCapped).toEqual({ max: 3 });
        const pool = new Pool();
        pool.addWorker('a').state = FINISHED;
        pool.addWorker('b');
        pool.addWorker('c');
        pool.addWorker('d');

        expect(liveTriggers(pool)).toEqual(['b', 'c', 'd']);
        expect(pool.getIdleWorker('nobody', 'nodejs24')).toBeUndefined();
        const never = standInWorker('never-called');
        expect(leastRecentlyUsedIdle([never, standInWorker('also-never')])).toBe(never);
    });

    it('badPath_theCapFromTheEnvironmentIsAWholeNumberOfAtLeastOne', () => {
        expect(maxWorkersOf({ HCM_EMULATOR_MAX_WORKERS: '12' })).toBe(12);
        for (const text of [undefined, '', '0', '-3', '2.5', 'many']) {
            expect(maxWorkersOf({ HCM_EMULATOR_MAX_WORKERS: text })).toBe(DEFAULT_MAX_WORKERS);
        }
    });

    it('badPath_anEventTriggersWorkerIsNeverStoppedNorCountedSinceItsEventsWaitInOneLine', () => {
        const { Pool } = standInPool();
        capWorkerPool(Pool.prototype, 1);
        const pool = new Pool();
        // A Firestore trigger's worker, used long ago and idle: stopping it would cold-start the next event while the
        // emulator holds every other event behind it (lesson 822).
        const history = pool.addWorker({
            id: 'history-onPoiWrite',
            eventTrigger: { eventType: 'google.cloud.firestore.document.v1.written' },
        });
        pool.getIdleWorker('history-onPoiWrite', 'nodejs24');
        const session = pool.addWorker('admin-session') as StandInWorker;
        pool.getIdleWorker('admin-session', 'nodejs24');

        expect(history.hcmEvent).toBe(true);
        expect(session.hcmEvent).toBe(false);
        expect(liveTriggers(pool)).toEqual(['history-onPoiWrite', 'admin-session']);
        // A second callable past the cap of one stops the other callable, not the older event trigger's worker.
        pool.addWorker('setup-status');
        pool.getIdleWorker('setup-status', 'nodejs24');
        expect(session.state).toBe(FINISHING);
        expect(history.state).toBe(IDLE);
        expect(leastRecentlyUsedIdle([history])).toBeUndefined();
        expect(trim(pool, 0)).toBe(1);
        expect(history.state).toBe(IDLE);
        expect([isEventTrigger(null), isEventTrigger('history-onPoiWrite'), isEventTrigger({ httpsTrigger: {} })]).toEqual([
            false,
            false,
            false,
        ]);
    });
});

/** A worker as the emulator starts one: `started()` is its health check answered, `failed()` its start given up. */
class StartingWorker implements WaitedWorker {
    readonly #listeners: (() => void)[] = [];
    readonly stateEvents = { on: (_idle: string, listener: () => void) => this.#listeners.push(listener) };
    readonly runtime = { process: { kill: () => true } };
    readonly triggerKey: string;
    hcmFresh = true;
    state = 'CREATED';
    started: () => void = () => undefined;
    failed: (reason: unknown) => void = () => undefined;
    readonly #ready = new Promise<void>((resolve, reject) => {
        this.started = () => {
            this.idle();
            resolve();
        };
        this.failed = reject;
    });

    constructor(triggerKey: string) {
        this.triggerKey = triggerKey;
    }

    waitForSocketReady: () => Promise<void> = () => this.#ready;

    idle(): void {
        this.state = IDLE;
        for (const listener of this.#listeners) {
            listener();
        }
    }
}

/** The emulator's own handling of a call: an idle worker at once, else a new one waited for, then whichever is idle. */
function callsOver() {
    class Pool {
        readonly workers = new Map<string, StartingWorker[]>();

        addWorker(...args: unknown[]): WaitedWorker {
            const worker = new StartingWorker(String(args[0]));
            this.workers.set(worker.triggerKey, [...this.of(worker.triggerKey), worker]);
            return worker;
        }

        of(name: string): StartingWorker[] {
            return this.workers.get(name) ?? [];
        }
    }
    handIdleWorkersOn(Pool.prototype);
    const pool = new Pool();
    const call = async (name: string): Promise<StartingWorker> => {
        const idle = (): StartingWorker | undefined => pool.of(name).find((worker) => worker.state === IDLE);
        if (idle() === undefined) {
            await pool.addWorker(name).waitForSocketReady();
        }
        const worker = idle();
        if (worker === undefined) {
            throw new Error('no idle worker');
        }
        worker.state = 'BUSY';
        return worker;
    };
    return { pool, call };
}

describe('a call that finds every worker of its function busy', () => {
    it('happyPath_goesToTheFirstWorkerThatGetsFreeInsteadOfWaitingForItsOwnColdStart', async () => {
        const { pool, call } = callsOver();
        const first = call('history-revert');
        pool.of('history-revert')[0]?.started();
        const warm = await first;
        const second = call('history-revert');
        // The warm worker ends its call while the second one's own worker still starts.
        warm.idle();

        expect(await second).toBe(warm);
        // The worker it did not need stays for a later call, and the cap may stop it.
        const spare = pool.of('history-revert')[1];
        spare?.started();
        expect(spare?.hcmFresh).toBe(false);
        expect(await call('history-revert')).toBe(spare);
    });

    it('happyPath_aFreeWorkerTakesOneWaitingCallTheOldestAndOnlyOfItsOwnFunction', async () => {
        const { pool, call } = callsOver();
        const served: string[] = [];
        const waiting = ['a', 'b'].map(async (name) => {
            const worker = await call('history-revert');
            served.push(name);
            return worker;
        });
        const other = call('admin-session');
        pool.of('history-revert')[1]?.started();
        const worker = await waiting[0];

        expect(served).toEqual(['a']);
        worker?.idle();
        expect(await waiting[1]).toBe(worker);
        expect(served).toEqual(['a', 'b']);
        pool.of('admin-session')[0]?.started();
        expect((await other).triggerKey).toBe('admin-session');
    });

    it('badPath_aWorkerThatFailsToStartFailsItsCallAndLeavesTheLine', async () => {
        const { pool, call } = callsOver();
        const broken = call('history-revert');
        const next = call('history-revert');
        pool.of('history-revert')[0]?.failed(new Error('Failed to load function.'));

        await expect(broken).rejects.toThrow('Failed to load function.');
        pool.of('history-revert')[1]?.started();
        expect(await next).toBe(pool.of('history-revert')[1]);
        const refused = call('admin-session');
        pool.of('admin-session')[0]?.failed('killed');
        await expect(refused).rejects.toThrow('killed');
    });

    it('badPath_aFailedStartEndsTheWaitOfTheCallWhoseOwnWorkerServedAnother', async () => {
        const { pool, call } = callsOver();
        const first = call('history-onPoiWrite');
        const second = call('history-onPoiWrite');
        const outcome = second.catch((error: unknown) => (error as Error).message);
        // The second call's worker is ready first and serves the first call; an event trigger's worker never gets idle again.
        pool.of('history-onPoiWrite')[1]?.started();
        expect(await first).toBe(pool.of('history-onPoiWrite')[1]);
        pool.of('history-onPoiWrite')[0]?.failed(new Error('Failed to load function.'));
        const stillWaiting = new Promise((resolve) => setTimeout(resolve, 0, 'still waiting'));

        expect(await Promise.race([outcome, stillWaiting])).toBe('Failed to load function.');
    });

    it('happyPath_aFailedStartFailsNoCallWhileTheWorkersStillStartingCoverTheLine', async () => {
        const { pool, call } = callsOver();
        const first = call('history-revert');
        pool.of('history-revert')[0]?.started();
        const warm = await first;
        const second = call('history-revert');
        const third = call('history-revert');
        // The warm worker serves the second call, so its own worker is a spare: the third call needs only one of the two.
        warm.idle();
        expect(await second).toBe(warm);
        pool.of('history-revert')[2]?.failed(new Error('Failed to load function.'));
        pool.of('history-revert')[1]?.started();

        expect(await third).toBe(pool.of('history-revert')[1]);
    });
});
