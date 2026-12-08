import { compareRelease, type InstallState, type ServiceState } from '@hcm/shared';

import { isRunning, type InstallSlice, type InstallTargetView } from '../install/model.js';
import { INSTALL_CHIP } from './install-steps.js';
import type { ProvisionItemState, SetupState } from './state.js';

/** The states Update the map installs from: behind the admin, or stopped (its Try again, finding 1 of the M6 review). */
const UPDATE_STATES: ReadonlySet<InstallState> = new Set<InstallState>(['updateAvailable', 'failed']);

/**
 * Whether Update the map installs `view`'s target: behind or stopped, and the imagery pipeline also when a look found it
 * not installed with nothing in its way (an owner whose server came from GitHub Actions, or whose pipeline was blocked
 * at the first click: finding 3 of the M6 review). The public map's first publish stays its own click (step i). A pipeline
 * this admin's bundle cannot install (`pipelineOff`, finding 43 of 2026-11-01) is never submitted.
 */
export function updates(view: InstallTargetView, install: InstallSlice): boolean {
    if (view.target === 'pipeline' && install.pipelineOff !== null) {
        return false;
    }
    return UPDATE_STATES.has(view.state) || missingPipeline(view) || olderPipeline(view, install.server);
}

function olderPipeline(view: InstallTargetView, server: InstallTargetView): boolean {
    if (view.target !== 'pipeline' || view.state !== 'installed' || server.state !== 'installed') {
        return false;
    }
    return releaseBehind(view, server);
}

function releaseBehind(view: InstallTargetView, server: InstallTargetView): boolean {
    if (view.installedRelease === null || server.installedRelease === null) {
        return false;
    }
    const times = { installed: view.installedReleaseTime, bundle: server.installedReleaseTime };
    return compareRelease(view.installedRelease, server.installedRelease, times) < 0;
}

/** A pipeline a look found not installed with nothing in its way. */
function missingPipeline(view: InstallTargetView): boolean {
    return view.target === 'pipeline' && view.state === 'notInstalled' && view.checkedAt !== null && view.blocker === null;
}

/** The notices the cards set themselves while an update cannot go on; a look that answers lifts them. */
export type WaitNotice =
    | 'adminSetup.install.waitsForServer'
    | 'adminSetup.install.followPaused'
    | 'adminSetup.install.waitsForSignIn'
    | 'adminSetup.install.serverStopped';
const WAIT_NOTICES: ReadonlySet<string> = new Set<WaitNotice>([
    'adminSetup.install.waitsForServer',
    'adminSetup.install.followPaused',
    'adminSetup.install.waitsForSignIn',
    'adminSetup.install.serverStopped',
]);

/**
 * Whether a look lifts `notice`: any answered look a paused watch's or a held update's (the update starts with that
 * token); the server's stop only once the target builds again or is in place.
 */
export function lifts(notice: string, view: InstallTargetView): boolean {
    return answered(view) && (notice === 'adminSetup.install.serverStopped' ? buildingOrInPlace(view) : WAIT_NOTICES.has(notice));
}

/** A look that answered: done, without an error. */
function answered(view: InstallTargetView): boolean {
    return view.checkedAt !== null && !view.looking && view.error === null;
}

function buildingOrInPlace(view: InstallTargetView): boolean {
    return isRunning(view.state) || view.state === 'installed';
}

/**
 * The step's chip: a card that shows an error (an update refused, as `adminOutdated` when the admin was redeployed while
 * the server built) never wears the "done" chip that kept it closed (the live finding of 2026-11-14).
 */
export function chipOf(view: InstallTargetView): ServiceState {
    const chip = INSTALL_CHIP[view.state];
    return chip === 'ok' && view.error !== null ? 'invalid' : chip;
}

/** The pipeline's reason, kept when it is the bundle's `notAvailable` (any other local answer says nothing of the bundle). */
export const PIPELINE_NOT_AVAILABLE = 'apiError.install.notAvailable';

/**
 * The states never recorded: a passing Google outage says nothing of what is installed, and recording it would make
 * Setup look not done until the next look with a token (finding 5 of the M6 review).
 */
export const UNRECORDED: ReadonlySet<InstallState> = new Set<InstallState>(['unavailable']);

/**
 * A target a look saw settled: neither running, nor clicked, nor `unavailable` (a read Google could not answer says
 * nothing of the build: the review of the stale fixes, one failed read let Provision's record go to the old server).
 */
export function settled(view: InstallTargetView): boolean {
    return view.checkedAt !== null && !isRunning(view.state) && !UNRECORDED.has(view.state) && !view.busy;
}

/**
 * Finding 28 of 2026-10-31: a server build stopped at a permission Prepare the project grants (firebase-tools' actAs check
 * on the App Engine default account): step c's `iam` item is not done after all, so Retry what failed (offered on the
 * server's card) runs that item only. The step's own chip is left as it is: steps (d) onwards wait for (c), and the server
 * card, which says what to do, must stay open.
 */
export function needsInstallerPermission(state: SetupState): SetupState {
    const items = state.provision.items.map((item): ProvisionItemState =>
        item.id === 'iam' ? { id: item.id, state: 'invalid', detail: { key: 'adminSetup.provision.installerPermission' } } : item,
    );
    return { ...state, provision: { ...state.provision, items } };
}

/** What a record is made again for: the target's state and, finding 74 of 2026-11-03, the pipeline image it runs. */
export function recordKey(view: InstallTargetView): string {
    return `${view.state} ${view.installedRelease ?? ''} ${view.image ?? ''}`;
}

/**
 * Finding 59 of 2026-11-02: a flow that has not looked at Google yet (an update clicked right after Setup opened, or
 * from Home's tile) reports its first view, "Not installed", with the click's `busy`; the card keeps what it showed
 * (the recorded target) and takes only the click's `busy`, `error`, `blocker` and whether a look runs until the first
 * look. A look Google could not answer shows `unavailable` with its error (the review of 6858f8a: the recorded
 * view won, and a recorded build at work stayed "Checking the installation…" after the read had failed), except over a
 * build recorded at work, which may still run (the review of the stale fixes: as `unavailable` it no longer held back
 * Update the map).
 */
export function shownView(view: InstallTargetView, known: InstallTargetView): InstallTargetView {
    if (view.checkedAt !== null || known.checkedAt === null) {
        return view;
    }
    const failed = view.state === 'unavailable' && !isRunning(known.state) ? { state: view.state } : {};
    return { ...known, busy: view.busy, error: view.error, blocker: view.blocker, looking: view.looking, ...failed };
}
