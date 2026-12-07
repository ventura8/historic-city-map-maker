/**
 * One computer's profile in `<hcm-worker-household>` (2026-12-07, `docs/research/M26-governor.md` *Another computer's profile*): the
 * owner chooses Automatic, Quiet or Full for a computer from any computer's admin (`worker.manage` `profile`); its worker applies it at
 * its next check-in. Until it does, the line says so ("Applies within a minute", or that it applies when the computer is back on).
 */
import { html, type TemplateResult } from 'lit';

import type { PartContext } from './household-parts.js';
import type { ComputerViewPort, HouseholdViewPort } from './worker-port.js';

type Choice = NonNullable<ComputerViewPort['wantedProfile']>;

const CHOICES: readonly Choice[] = ['auto', 'quiet', 'full'];

/** The choice in force: the one waiting to be applied, else the owner's (the worker says `owner` when it was chosen), else Automatic. */
function chosenOf(computer: ComputerViewPort): Choice {
    if (computer.wantedProfile !== null) {
        return computer.wantedProfile;
    }
    const said = computer.share;
    return said?.why === 'owner' && said.profile !== 'paused' ? said.profile : 'auto';
}

/** While the worker has not applied the last choice: when it will (within a minute, or when the computer is back on). */
function pendingWords({ t }: PartContext, computer: ComputerViewPort): string {
    const wanted = computer.wantedProfile;
    if (wanted === null) {
        return '';
    }
    const key = computer.online ? 'adminWorkerHousehold.profilePending' : 'adminWorkerHousehold.profileOffline';
    return t(key, { profile: t(`adminWorkerHousehold.profile.${wanted}`) });
}

/** One choice: the one in force tonal and pressed, the others text. */
function choiceButton(context: PartContext, view: HouseholdViewPort, computer: ComputerViewPort, value: Choice): TemplateResult {
    const pressed = value === chosenOf(computer);
    return html`<hcm-button
        variant=${pressed ? 'tonal' : 'text'}
        .pressed=${pressed}
        data-profile-choice=${value}
        ?disabled=${view.acting !== null}
        @click=${() => void context.household.intents.profile(computer.id, value)}
        >${context.t(`adminWorkerHousehold.profile.${value}`)}</hcm-button
    >`;
}

/** The choices (the one in force pressed) and, while the worker has not applied the last one, when it will. */
export function profilePart(context: PartContext, view: HouseholdViewPort, computer: ComputerViewPort): TemplateResult {
    if (computer.revoked || computer.removal !== null) {
        return html``;
    }
    return html`<div
            class="actions"
            role="group"
            aria-label=${context.t('adminWorkerHousehold.profile')}
            data-profile=${chosenOf(computer)}
        >
            ${CHOICES.map((value) => choiceButton(context, view, computer, value))}
        </div>
        <p class="note" role="status" data-profile-pending=${computer.wantedProfile ?? 'none'}>${pendingWords(context, computer)}</p>`;
}
