/**
 * The Setup Assistant's install cards (`docs/research/M6-interfaces.md` §1.7, §1.8, §4.1): Install the server (d), the
 * imagery pipeline (d3, started by the same click) and Publish the map (i), each over one install flow
 * (`../install/install-flow.ts`). Each flow's view lands in the state's `install` slice; the pipeline's and the site's
 * steps take their chip from it (the server's step is the deployment's, `deploy.ts`, which also claims). Update the map
 * submits every target that is behind with one click (one consent without a live token): the server first, then the
 * pipeline and the site once the server is installed (2026-11-12: a pipeline image that went in before its server made
 * the local worker's claims refused until the server caught up). Finding 65 of 2026-11-02: the same click and consent also apply the
 * Provision items whose definition changed since the project was last prepared (`provisionDue` on the slice; the
 * pipeline's public pull and the 7-day raw delivery of M7, for one), beside the builds.
 */
import { INSTALL_TARGETS, type InstallTarget } from '@hcm/shared';

import { createInstallFlow, type InstallFlow } from '../install/install-flow.js';
import { isRunning, type InstallTargetView } from '../install/model.js';
import type { InstallAccess } from '../install/ports.js';
import type { GoogleAccess } from './ports.js';
import type { SetupContext } from './context.js';
import { googleAccess, liveAccess } from './google-access.js';
import { installRecordOf } from './install-records.js';
import { INSTALL_STEP_OF } from './install-steps.js';
import {
    chipOf,
    lifts,
    needsInstallerPermission,
    PIPELINE_NOT_AVAILABLE,
    recordKey,
    settled,
    shownView,
    UNRECORDED,
    updates,
    type WaitNotice,
} from './install-card-state.js';
import type { InstallCards, ProvisionUpdate } from './install-cards.js';
import { HeldInstallTargets } from './install-held.js';
import type { SetupStepId } from './steps.js';

function accessOf(access: { readonly token: string } | null): InstallAccess | null {
    return access === null ? null : { token: access.token };
}

export type { InstallCards, ProvisionUpdate } from './install-cards.js';

class Cards implements InstallCards {
    readonly #ctx: SetupContext;
    readonly #provisionUpdate: ProvisionUpdate;
    readonly #flows: Readonly<Record<InstallTarget, InstallFlow>>;
    /**
     * The targets Update the map submits once the server it installs is in: the site (its pages call the new functions)
     * and the pipeline (2026-11-12: the job's image is what `worker.image` hands the local worker, whose claims an older
     * server refuses).
     */
    readonly #held: HeldInstallTargets;
    /** The state (and image) last recorded of each target (`setup.recordCloud`, an admin session only). */
    readonly #recorded = new Map<InstallTarget, string>();
    /** The records under way, one after another: concurrent ones contend for `setup/status` and may land out of order. */
    #recording: Promise<void> = Promise.resolve();
    /** The stopped server build whose missing permission step c was told of (once: a Retry what failed may follow). */
    #permissionFor: string | null = null;
    /** Finding 71: Update the map's server build settled (installed, failed or stopped); Provision's record waits for it. */
    #serverSettled: (() => void) | null = null;
    /** The one read of whether this admin's bundle can install the pipeline (finding 43 of 2026-11-01). */
    #pipelineChecked: Promise<void> | null = null;

    constructor(ctx: SetupContext, provisionUpdate: ProvisionUpdate) {
        this.#ctx = ctx;
        this.#held = new HeldInstallTargets(ctx.deps);
        this.#provisionUpdate = provisionUpdate;
        this.#flows = {
            server: this.#flow('server'),
            pipeline: this.#flow('pipeline'),
            site: this.#flow('site'),
        };
    }

    watch(targets: readonly InstallTarget[]): void {
        const paused = this.#live() === null;
        this.#tellWaiting(this.#held.targets, paused ? 'adminSetup.install.waitsForSignIn' : 'adminSetup.install.waitsForServer', paused);
        if (targets.includes('pipeline')) {
            void this.#checkPipeline();
        }
        targets.forEach((target) => {
            this.#flows[target].watch();
        });
        this.#offerContinueOverRecords(targets);
    }

    /**
     * Lesson 721 (2026-11-14): a page opened without a Google token (the admin reloads itself after a deploy) shows a build
     * that only the record says is at work; its flow has never looked, so it never paused, and step d3 said "Last seen
     * installing" with no button. Such a card now says the follow is paused and offers Continue, whose token looks again.
     */
    #offerContinueOverRecords(targets: readonly InstallTarget[]): void {
        if (this.#live() !== null) {
            return;
        }
        const { install } = this.#ctx.state();
        const stale = targets.filter((target) => install[target].recorded && isRunning(install[target].state));
        this.#tellWaiting(stale, 'adminSetup.install.followPaused', true);
    }

    async installServer(): Promise<void> {
        this.#ctx.count('deploy', 'inputs');
        await this.#flows.server.install();
        await this.#checkPipeline();
        const access = this.#live();
        if (access !== null && this.#pipelineMayInstall()) {
            await this.#flows.pipeline.installWith(access);
        }
    }

    async install(target: InstallTarget): Promise<void> {
        this.#ctx.count(INSTALL_STEP_OF[target], 'inputs');
        await this.#flows[target].install();
    }

    async updateMap(step: SetupStepId): Promise<void> {
        this.#ctx.count(step, 'inputs');
        await this.#checkPipeline();
        // What the cards show: a target recorded behind (`setup/status.install`) counts before its flow has looked.
        if (this.#due().length === 0 && this.#ctx.state().install.provisionDue.length === 0) {
            return;
        }
        const access = await googleAccess(this.#ctx, step, 'cloudPlatform', true);
        // 2026-11-14: a build only a record says is at work no longer hides the update; the click looks at it with its token
        // first and goes on only when no build is at work (finding 71: Provision's record waits for the server's build).
        if (access !== null && (await this.#settledRecords())) {
            await this.#update(this.#due(), this.#ctx.state().install.provisionDue.length > 0, access);
        }
    }

    #due(): readonly InstallTarget[] {
        const { install } = this.#ctx.state();
        return INSTALL_TARGETS.filter((target) => updates(install[target], install));
    }

    async #settledRecords(): Promise<boolean> {
        const atWork = (target: InstallTarget): boolean => isRunning(this.#ctx.state().install[target].state);
        // 2026-12-03: a record saying a target is newer than this admin (a server built without its commit) is looked at
        // again too: a redeploy since may have put this admin's release in place, and only a look can tell.
        const recheck = (target: InstallTarget): boolean => atWork(target) || this.#ctx.state().install[target].state === 'newerInstalled';
        const stale = INSTALL_TARGETS.filter((target) => this.#ctx.state().install[target].recorded && recheck(target));
        await Promise.all(stale.map((target) => this.#flows[target].refresh()));
        return !INSTALL_TARGETS.some(atWork);
    }

    /**
     * The targets behind built (the pipeline and the site after the server) beside Provision's changed items, with the
     * click's token.
     * Finding 71 of 2026-11-02: Provision's record (`setup.recordCloud` with the item set's version) waits until the server
     * this update installs has settled: the server before it refuses a record naming the set's version (its request schema
     * is strict), so the version reached was never recorded and the card kept offering the update.
     */
    async #update(behind: readonly InstallTarget[], provisionDue: boolean, access: GoogleAccess): Promise<void> {
        if (behind.includes('server')) {
            this.#held.save(behind.filter((target) => target !== 'server'));
            this.#tellWaiting(this.#held.targets, 'adminSetup.install.waitsForServer', false);
        }
        const now = behind.filter((target) => !this.#held.targets.includes(target));
        const recordAfter = now.includes('server') ? this.#serverSettles() : Promise.resolve();
        const provision = provisionDue ? [this.#provisionUpdate(access, recordAfter)] : [];
        await Promise.all([...provision, ...now.map((target) => this.#flows[target].installWith({ token: access.token }))]);
    }

    /** Settles once the server's build (which this update submits) has settled; a later update replaces the wait. */
    #serverSettles(): Promise<void> {
        this.#serverSettled?.();
        return new Promise((settled) => {
            this.#serverSettled = settled;
        });
    }

    async installOver(target: InstallTarget): Promise<void> {
        const step = INSTALL_STEP_OF[target];
        this.#ctx.count(step, 'inputs');
        const access = accessOf(await googleAccess(this.#ctx, step, 'cloudPlatform', true));
        if (access !== null) {
            await this.#flows[target].installOver(access);
        }
    }

    async recheck(target: InstallTarget): Promise<void> {
        this.#ctx.count(INSTALL_STEP_OF[target], 'inputs');
        const access = accessOf(await googleAccess(this.#ctx, INSTALL_STEP_OF[target], 'cloudPlatform', true));
        if (access !== null) {
            // An update held for a token (`waitsForSignIn`) goes on: the server's look with this token starts it.
            if (this.#held.targets.includes(target)) {
                this.#tellWaiting(this.#held.targets, 'adminSetup.install.waitsForServer', false);
                await this.#flows.server.refresh();
                this.#flows.server.watch();
                return;
            }
            await this.#flows[target].refresh();
            this.#flows[target].watch();
        }
    }

    dispose(): void {
        INSTALL_TARGETS.forEach((target) => {
            this.#flows[target].dispose();
        });
        this.#serverSettled?.();
        this.#serverSettled = null;
    }

    #live(): InstallAccess | null {
        return accessOf(liveAccess(this.#ctx, 'cloudPlatform'));
    }

    /** Nothing in the pipeline's way: neither this admin's bundle nor its card's last look. */
    #pipelineMayInstall(): boolean {
        return this.#ctx.state().install.pipelineOff === null && this.#flows.pipeline.view().blocker === null;
    }

    /**
     * Reads once, without a token, whether this admin's bundle can install the pipeline (the admin's own origin): when it
     * cannot, the slice says why and the card offers no button (finding 43 of 2026-11-01). A failed read says nothing.
     */
    #checkPipeline(): Promise<void> {
        this.#pipelineChecked ??= this.#ctx.deps.installer
            .localBlocker('pipeline')
            .catch(() => null)
            .then((reason) => {
                if (reason?.key === PIPELINE_NOT_AVAILABLE) {
                    this.#ctx.update((state) => ({ ...state, install: { ...state.install, pipelineOff: reason } }));
                }
            });
        return this.#pipelineChecked;
    }

    #flow(target: InstallTarget): InstallFlow {
        const step = INSTALL_STEP_OF[target];
        const { deps } = this.#ctx;
        return createInstallFlow({
            target,
            installer: deps.installer,
            clock: deps.clock,
            visibility: deps.visibility,
            log: deps.log.child(`install-${target}`),
            release: deps.host.release,
            releaseTime: deps.host.releaseTime,
            liveAccess: () => this.#live(),
            clickAccess: async () => accessOf(await googleAccess(this.#ctx, step, 'cloudPlatform', true)),
            report: (view) => {
                this.#report(view);
            },
            expired: () => {
                this.#ctx.deps.google.drop();
                this.#ctx.patchStep(step, { needsContinue: true });
            },
            paused: () => {
                this.#ctx.patchStep(step, { needsContinue: true, error: { key: 'adminSetup.install.followPaused' } });
                if (target === 'server') {
                    this.#tellWaiting(this.#held.targets, 'adminSetup.install.waitsForSignIn', true);
                }
            },
        });
    }

    #report(reported: InstallTargetView): void {
        const view = shownView(reported, this.#ctx.state().install[reported.target]);
        this.#ctx.update((state) => ({ ...state, install: { ...state.install, [view.target]: view } }));
        this.#record(view);
        const step = INSTALL_STEP_OF[view.target];
        this.#clearWaitNotice(step, view);
        if (view.target === 'server') {
            this.#ctx.patchStep(step, { busy: view.busy });
            this.#permissionToProvision(view);
            this.#afterServer(view);
            this.#settledServer(view);
            return;
        }
        const state = this.#held.targets.includes(view.target) ? 'pending' : chipOf(view);
        this.#ctx.patchStep(step, { state, busy: view.busy, checkedAt: view.checkedAt });
    }

    /** A look that answered lifts the card's own notice of a paused watch or a held update (the step's Continue too). */
    #clearWaitNotice(step: SetupStepId, view: InstallTargetView): void {
        const notice = this.#ctx.state().steps[step].error?.key;
        if (notice !== undefined && lifts(notice, view) && !this.#held.targets.includes(view.target)) {
            this.#ctx.patchStep(step, { needsContinue: false, error: null });
        }
    }

    /**
     * In an admin session, a target whose state changed is recorded in `setup/status` (Home reads it without a token); in
     * start-up mode the bootstrap record keeps it (`install-records.ts`).
     */
    #record(view: InstallTargetView): void {
        if (!this.#records(view)) {
            return;
        }
        this.#recorded.set(view.target, recordKey(view));
        // Finding 39: a server from before the build times refuses a record naming one; it reads them once it names its own.
        const timed = this.#ctx.state().install.server.installedReleaseTime !== null;
        const install = { [view.target]: installRecordOf(view, this.#ctx.nowIso(), timed) };
        this.#recording = this.#recording
            .then(async () => {
                await this.#ctx.deps.backend.recordCloud({ install });
            })
            .catch((error: unknown) => {
                this.#ctx.deps.log.warn('install state not recorded', { target: view.target, error: String(error) });
            });
    }

    /**
     * An admin session records an observed target whose state (or image, finding 74) changed, but never a passing outage
     * nor a view that is itself a record's (it says nothing new).
     */
    #records(view: InstallTargetView): boolean {
        const changed = view.checkedAt !== null && !view.recorded && this.#recorded.get(view.target) !== recordKey(view);
        return this.#ctx.state().mode === 'normal' && changed && !UNRECORDED.has(view.state);
    }

    /** A stopped server build that lacks a permission of step c marks c's `iam` item to run again, once per build. */
    #permissionToProvision(view: InstallTargetView): void {
        if (!view.fixInProvision || view.buildId === this.#permissionFor) {
            return;
        }
        this.#permissionFor = view.buildId;
        this.#ctx.update(needsInstallerPermission);
    }

    /** Update the map waits for the server, whose build has settled. */
    #afterServerDue(view: InstallTargetView): boolean {
        return this.#held.targets.length > 0 && !view.recorded && !view.looking && settled(view);
    }

    /** Finding 71: the server's build, which Provision's record waits for, has settled (see `settled`). */
    #settledServer(view: InstallTargetView): void {
        if (this.#serverSettled !== null && settled(view)) {
            this.#serverSettled();
            this.#serverSettled = null;
        }
    }

    /**
     * Update the map's pipeline and site, once the server they waited for is installed, with the live token; without one
     * they stay held and their cards offer Continue, whose token starts them (2026-11-14). A server that stopped submits
     * neither (a pipeline image ahead of its server would make the local worker's claims refused): their cards say so.
     */
    #afterServer(view: InstallTargetView): void {
        if (!this.#afterServerDue(view)) {
            return;
        }
        const targets = this.#held.targets;
        if (view.error !== null) {
            this.#tellWaiting(targets, 'adminSetup.install.followPaused', true);
            return;
        }
        if (!this.#installedServer(view)) {
            this.#releaseAfterServer(view, null);
            return;
        }
        const access = this.#live();
        if (access === null) {
            // The live finding of 2026-11-14: the update was dropped here with an info line only, so the pipeline never
            // started and its card said nothing. It now stays due, and its card offers Continue, whose token starts it.
            this.#ctx.deps.log.warn('update waits for a live token', { targets: targets.join(',') });
            this.#tellWaiting(targets, 'adminSetup.install.waitsForSignIn', true);
            return;
        }
        this.#releaseAfterServer(view, access);
    }

    #installedServer(view: InstallTargetView): boolean {
        return view.state === 'installed' && view.installedRelease === this.#ctx.deps.host.release;
    }

    /** The held targets go: with the token once the server is in, else (the server stopped) each card says why. */
    #releaseAfterServer(view: InstallTargetView, access: InstallAccess | null): void {
        const targets = this.#held.targets;
        this.#held.targets = [];
        if (access === null) {
            this.#held.save([]);
            this.#ctx.deps.log.warn('update not started: the server stopped', { targets: targets.join(','), server: view.state });
            this.#tellWaiting(targets, 'adminSetup.install.serverStopped', false);
            return;
        }
        targets.forEach((target) => {
            void this.#flows[target].installWith(access).then(() => {
                this.#held.finished(target);
            });
        });
    }

    /** Each target an update holds back says why on its card (with Continue when a new token is what it waits for). */
    #tellWaiting(targets: readonly InstallTarget[], key: WaitNotice, needsContinue: boolean): void {
        targets.forEach((target) => {
            const waiting = this.#held.targets.includes(target) ? { state: 'pending' as const } : {};
            this.#ctx.patchStep(INSTALL_STEP_OF[target], { ...waiting, needsContinue, error: { key } });
        });
    }
}

/** The install cards over the Setup Assistant's context. */
export function createInstallCards(ctx: SetupContext, provisionUpdate: ProvisionUpdate): InstallCards {
    return new Cards(ctx, provisionUpdate);
}
