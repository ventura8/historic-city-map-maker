// M32 (docs/research/M32-spot.md §3): the SPOT row's account and the box its CNES key is pasted into.
import { DEFAULT_SOURCES } from '@hcm/shared/sources';
import { axeViolations } from '@hcm/test-support/axe';
import { html } from 'lit';
import { afterEach, describe, expect, it } from 'vitest';

import { defineHcmSetupSources, type HcmSetupSources } from '../../../src/admin/setup/hcm-setup-sources.js';
import { cleanup, fixture, shadowPart } from '../../helpers.js';
import { FakeSetupPort, setupView, type ViewChanges } from './fixtures.js';

defineHcmSetupSources();

async function sources(changes: ViewChanges = {}) {
    const port = new FakeSetupPort(setupView(changes));
    const element = await fixture<HcmSetupSources>(
        html`<hcm-setup-sources .view=${port.getState()} .intents=${port.intents} locale="en"></hcm-setup-sources>`,
    );
    return { port, element };
}

/** The SPOT row's own words. */
function text(element: Element): string {
    return element.shadowRoot?.querySelector('[data-source="spot"]')?.textContent.replace(/\s+/g, ' ') ?? '';
}

describe('the SPOT row', () => {
    afterEach(cleanup);

    it('happyPath_spotOnShowsItsStepsAndSavesAPastedKey @S-A244-HAPPY-KEY', async () => {
        const choices = { ...DEFAULT_SOURCES, spot: true };
        const base = setupView().sources;
        const { port, element } = await sources({ sources: { ...base, choices } });
        const box = shadowPart(element, '#geodes-key') as HTMLInputElement;

        box.value = ' e2e-geodes-key-ok ';
        box.dispatchEvent(new InputEvent('input', { inputType: 'insertFromPaste', bubbles: true }));

        expect(port.calls).toEqual([['saveGeodes', 'e2e-geodes-key-ok']]);
        expect(box.value).toBe('');
        expect(text(element)).toContain('Account needed');
        expect(element.shadowRoot?.querySelector('a[href="https://geodes-portal.cnes.fr/"]')).not.toBeNull();
        expect(await axeViolations(element)).toEqual([]);
        cleanup();

        const saved = await sources({
            sources: { ...base, choices, geodes: { savedAt: '2026-10-12T09:00:00.000Z', busy: false, error: null } },
        });
        expect(text(saved.element)).toContain('2026');
        expect(text(saved.element)).not.toContain('Account needed');
    });

    it('badPath_aKeyThatIsNotWholeOrNotSavedSaysSoAtTheBox @S-A244-BAD-KEY-SAVE', async () => {
        const choices = { ...DEFAULT_SOURCES, spot: true };
        const base = setupView().sources;
        const { port, element } = await sources({
            sources: { ...base, choices, geodes: { savedAt: null, busy: false, error: { key: 'apiError.unavailable' } } },
        });
        const box = shadowPart(element, '#geodes-key') as HTMLInputElement;
        const problem = shadowPart(element, '#geodes-problem');
        expect(problem.textContent.trim()).not.toBe('');

        box.value = 'short';
        box.dispatchEvent(new InputEvent('input', { inputType: 'insertText', bubbles: true }));
        box.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
        box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        await element.updateComplete;

        expect(port.calls).toEqual([]);
        expect(problem.textContent).toContain('whole');
        cleanup();

        const busy = await sources({ sources: { ...base, choices, geodes: { savedAt: null, busy: true, error: null } } });
        expect((shadowPart(busy.element, '#geodes-key') as HTMLInputElement).disabled).toBe(true);
    });
});
