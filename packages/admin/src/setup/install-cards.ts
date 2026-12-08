import type { InstallTarget } from '@hcm/shared';

import type { GoogleAccess } from './ports.js';
import type { SetupStepId } from './steps.js';

export interface InstallCards {
    /** Follows `targets` with the live token (no click). */
    watch(targets: readonly InstallTarget[]): void;
    /** Install the server (d): one click; the same click starts the imagery pipeline (d3). */
    installServer(): Promise<void>;
    /** Publish the map, or Try again on a card: one click. */
    install(target: InstallTarget): Promise<void>;
    /** Update the map: one click (and one consent without a live token), counted on `step`'s card. */
    updateMap(step: SetupStepId): Promise<void>;
    /**
     * "Install this admin's version anyway" on the card of a target newer than the admin, once the owner confirmed it (a
     * rollback, the live finding of 2026-11-12): the button and the confirmation (and one consent without a live token).
     */
    installOver(target: InstallTarget): Promise<void>;
    /** Check again on an install card: one look (the consent popup without a live token). */
    recheck(target: InstallTarget): Promise<void>;
    dispose(): void;
}

/**
 * Provision's part of an update (`ProvisionFlow.update`), with the update click's token; its record waits for `recordAfter`
 * (the server the same update installs: finding 71).
 */
export type ProvisionUpdate = (access: GoogleAccess, recordAfter: Promise<void>) => Promise<void>;
