// The parts of `<hcm-worker-household>` rendered on their own (W5): a busy computer's words, an old helper, the manual cleanup
// of a line without a file address, and the code a computer without a screen shows, typed into Connect computer.
import { translateAdminWorkerHousehold } from '@hcm/shared/admin-worker-household';
import { render, type TemplateResult } from 'lit';
import { afterEach, describe, expect, it } from 'vitest';

import { addPanel, manualCleanup, presence, versions, type PartContext } from '../../../src/admin/worker/household-parts.js';
import type { WorkerOsPort } from '../../../src/admin/worker/worker-port.js';
import { computer, FakeHousehold } from './fake-household.js';

afterEach(() => {
    document.body.replaceChildren();
});

/** A household whose cleanup line names no file between quotes. */
class UnquotedHousehold extends FakeHousehold {
    override cleanup(os: WorkerOsPort): string {
        return `remove-worker --os ${os}`;
    }
}

function contextOf(household: FakeHousehold = new FakeHousehold()): PartContext {
    return {
        t: (key, params) => translateAdminWorkerHousehold('en', key, params),
        locale: 'en',
        household,
        city: 'bucharest',
        copy: () => undefined,
        copiedText: () => '',
    };
}

function shown(template: TemplateResult): HTMLElement {
    const host = document.createElement('div');
    document.body.append(host);
    render(template, host);
    return host;
}

describe('presence and versions', () => {
    it('happyPath_aBusyComputerNamesItsJob', () => {
        expect(presence(contextOf(), computer({ state: 'busy', jobId: 'job-1966' }))).toBe('On. Working on job-1966');
    });

    it('badPath_aBusyComputerWithoutAJobIsWaiting', () => {
        expect(presence(contextOf(), computer({ state: 'busy', jobId: null }))).toBe('On. Waiting for work');
    });

    it('happyPath_anOlderHelperSaysItUpdatesItself', () => {
        expect(versions(contextOf(), computer({ starterCurrent: false }))).toContain('0123456789ab (older: it updates itself)');
    });
});

describe('manualCleanup', () => {
    it('badPath_aLineWithoutAFileAddressStillOffersTheLine', () => {
        const host = shown(manualCleanup(contextOf(new UnquotedHousehold()), computer({ revoked: true, os: 'mac' })));

        expect(host.querySelector('pre')?.textContent).toBe('remove-worker --os mac');
        expect(host.querySelector('a')?.getAttribute('href')).toBe('');
    });
});

describe('addPanel: a computer without a screen shows a code', () => {
    it('happyPath_theTypedCodeIsSentTrimmedAndInLowerCase', async () => {
        const household = new FakeHousehold();
        household.set({ adding: 'device', approval: 'approved' });
        const host = shown(addPanel(contextOf(household), household.state));
        const input = host.querySelector('input');
        if (input === null) {
            throw new Error('no code field');
        }
        input.value = ' ABCDEF-12345 ';
        host.querySelector('form')?.dispatchEvent(new SubmitEvent('submit', { cancelable: true }));
        await Promise.resolve();

        expect(household.calls).toEqual(['approve abcdef-12345']);
        expect(host.querySelector('[role="status"]')?.textContent).toBe('Approved. Keep the worker running until it appears in the list.');
    });

    it('badPath_whileAnotherActionRunsConnectWaits', () => {
        const household = new FakeHousehold();
        household.set({ adding: 'device', acting: 'w-0123456789abcdef' });
        const host = shown(addPanel(contextOf(household), household.state));

        expect(host.querySelector('button[type="submit"]')?.hasAttribute('disabled')).toBe(true);
        expect(host.querySelector('[role="status"]')?.textContent).toBe('');
    });
});
