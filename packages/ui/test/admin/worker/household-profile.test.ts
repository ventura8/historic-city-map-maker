// 2026-12-07: another computer's profile in `<hcm-worker-household>` (`household-profile.ts`): Automatic, Quiet and Full for each
// computer of the list; the one in force pressed; until the worker applies a choice, the line says when (within a minute, or when the
// computer is back on).
import { axeViolations } from '@hcm/test-support/axe';
import { translateAdminWorkerHousehold, type AdminWorkerHouseholdKey } from '@hcm/shared/admin-worker-household';
import { html, type LitElement } from 'lit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';

import { defineHcmButton } from '../../../src/components/button.js';
import { defineWorkerHousehold } from '../../../src/admin/worker/hcm-worker-household.js';
import { cleanup, deepFocus, fixture } from '../../helpers.js';
import { deep, deepAll, updated } from '../shell/fake-app.js';
import { computer, FakeHousehold } from './fake-household.js';

defineWorkerHousehold();
defineHcmButton();

function t(key: AdminWorkerHouseholdKey, params?: Readonly<Record<string, string>>, locale: 'ro' | 'en' = 'en'): string {
    return translateAdminWorkerHousehold(locale, key, params);
}

async function list(household: FakeHousehold, locale: 'ro' | 'en' = 'en'): Promise<LitElement> {
    const element = await fixture<LitElement>(
        html`<hcm-worker-household .household=${household} locale=${locale} city="bucharest" .level=${3}></hcm-worker-household>`,
    );
    await updated(element);
    return element;
}

function oneComputer(changes: Parameters<typeof computer>[0]): FakeHousehold {
    const household = new FakeHousehold();
    household.set({ computers: [computer(changes)] });
    return household;
}

function choice(element: Element, value: string): HTMLButtonElement {
    return deep(deep(element, '[data-profile]'), `button[data-value=${value}]`) as HTMLButtonElement;
}

describe('<hcm-worker-household>: the profile of a computer', () => {
    afterEach(cleanup);

    it('happyPath_theOwnersChoiceIsPressedAndAChoiceAsksTheComputer @S-A141-HAPPY-REMOTE-PROFILE', async () => {
        const household = oneComputer({ share: { profile: 'quiet', why: 'owner', cores: 8, threads: 2, memoryMb: 4096 } });
        const element = await list(household);

        expect(deep(element, '[data-profile]').getAttribute('data-profile')).toBe('quiet');
        expect(deepAll(deep(element, '[data-profile]'), 'button').map((button) => button.textContent.trim())).toEqual(
            (['auto', 'quiet', 'full'] as const).map((value) => t(`adminWorkerHousehold.profile.${value}`)),
        );
        expect(deep(element, '[data-profile-pending]').textContent.trim()).toBe('');
        expect(choice(element, 'quiet').getAttribute('aria-checked')).toBe('true');
        choice(element, 'full').click();
        expect(household.calls).toEqual(['profile w-0123456789abcdef full']);
        expect(await axeViolations(element)).toEqual([]);
    });

    it('happyPath_theKeyboardReachesFullWithoutChoosingQuietAndKeepsItsPlace @S-A141-HAPPY-REMOTE-PROFILE', async () => {
        const household = oneComputer({});
        const element = await list(household);
        choice(element, 'auto').focus();

        await userEvent.keyboard('{ArrowRight}{ArrowRight}');
        await vi.waitFor(() => {
            expect(deepFocus()).toBe(choice(element, 'full'));
        });
        expect(household.calls.filter((call) => call.startsWith('profile'))).toEqual([]);
        await userEvent.keyboard('{Enter}');
        expect(household.calls.filter((call) => call.startsWith('profile'))).toEqual(['profile w-0123456789abcdef full']);

        // While the server answers, and after: the focus is still on the choice.
        household.set({ acting: 'w-0123456789abcdef' });
        await updated(element);
        expect(choice(element, 'full').getAttribute('aria-disabled')).toBe('true');
        expect(deepFocus()).toBe(choice(element, 'full'));
        household.set({ acting: null, computers: [computer({ wantedProfile: 'full' })] });
        await updated(element);
        expect(deepFocus()).toBe(choice(element, 'full'));
        expect(choice(element, 'full').getAttribute('aria-checked')).toBe('true');
    });

    it('badPath_passingOverAKindOfComputerAsksForNoCode', async () => {
        const household = new FakeHousehold();
        household.set({ adding: 'device' });
        const element = await list(household);
        const before = [...household.calls];
        (deep(deep(element, '[data-kinds]'), 'button[data-value=device]') as HTMLButtonElement).focus();

        await userEvent.keyboard('{End}');
        await vi.waitFor(() => {
            expect(deepFocus()?.getAttribute('data-value')).toBe('headless');
        });
        expect(household.calls).toEqual(before);
    });

    it('happyPath_aChoiceNotAppliedYetSaysWhenItWill @S-A141-HAPPY-REMOTE-PROFILE', async () => {
        const online = await list(oneComputer({ wantedProfile: 'quiet' }), 'ro');

        expect(deep(online, '[data-profile]').getAttribute('data-profile')).toBe('quiet');
        expect(deep(online, '[data-profile-pending]').textContent.trim()).toBe(
            t('adminWorkerHousehold.profilePending', { profile: t('adminWorkerHousehold.profile.quiet', {}, 'ro') }, 'ro'),
        );
        cleanup();
        const off = await list(oneComputer({ wantedProfile: 'full', online: false }));
        expect(deep(off, '[data-profile-pending]').textContent.trim()).toBe(
            t('adminWorkerHousehold.profileOffline', { profile: t('adminWorkerHousehold.profile.full') }),
        );
    });

    it('badPath_aComputerNotChosenByTheOwnerIsAutomaticAndADisconnectedOneHasNoChoices @S-A141-BAD-REMOTE-PROFILE', async () => {
        const busy = await list(oneComputer({ share: { profile: 'quiet', why: 'user-active', cores: 8, threads: 2, memoryMb: 4096 } }));
        expect(deep(busy, '[data-profile]').getAttribute('data-profile')).toBe('auto');
        cleanup();
        const paused = await list(oneComputer({ share: { profile: 'paused', why: 'owner', cores: 8, threads: 1, memoryMb: 1024 } }));
        expect(deep(paused, '[data-profile]').getAttribute('data-profile')).toBe('auto');
        cleanup();
        const gone = await list(oneComputer({ revoked: true }));
        expect(deepAll(gone, '[data-profile]')).toHaveLength(0);
    });
});
