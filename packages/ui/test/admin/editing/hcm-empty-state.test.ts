import { axeViolations } from '@hcm/test-support/axe';
import { html, render } from 'lit';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { defineHcmEmptyState, HCM_EMPTY_STATE_TAG, type HcmEmptyState } from '../../../src/admin/editing/hcm-empty-state.js';
import { installFonts } from '../../../src/fonts/font-faces.js';
import { applyTheme, clearTheme } from '../../../src/theme/apply.js';
import { BASELINE_THEME } from '../../../src/theme/baseline.js';

const hosts: HTMLElement[] = [];

async function mountEmptyState(template: ReturnType<typeof html>): Promise<HcmEmptyState> {
    installFonts(document, '/packages/ui/fonts/');
    const host = document.createElement('div');
    host.style.inlineSize = '400px';
    document.body.append(host);
    applyTheme(host, BASELINE_THEME, 'light', false);
    hosts.push(host);
    render(template, host);
    const element = host.firstElementChild as HcmEmptyState;
    await element.updateComplete;
    return element;
}

describe('<hcm-empty-state>', () => {
    beforeAll(() => {
        defineHcmEmptyState();
    });

    afterEach(() => {
        for (const host of hosts.splice(0)) {
            clearTheme(host);
        }
        document.body.replaceChildren();
    });

    it('happyPath_registersWithDefaultRegistryAndRendersDefaults', async () => {
        defineHcmEmptyState();
        defineHcmEmptyState(customElements);
        expect(HCM_EMPTY_STATE_TAG).toBe('hcm-empty-state');
        expect(customElements.get(HCM_EMPTY_STATE_TAG)).toBeDefined();

        const element = await mountEmptyState(html`<hcm-empty-state></hcm-empty-state>`);

        expect(element.icon).toBe('info');
        expect(element.text).toBe('');
        expect(element.hint).toBe('');
        const icon = element.shadowRoot?.querySelector('hcm-icon');
        expect(icon?.getAttribute('name')).toBe('info');
        expect(icon?.getAttribute('aria-hidden')).toBe('true');
        expect(element.shadowRoot?.querySelectorAll('p').length).toBe(1);
        expect(element.shadowRoot?.querySelector('p.hint')).toBeNull();
    });

    it('happyPath_rendersTextHintAndSlottedActionAndUpdatesHint', async () => {
        const element = await mountEmptyState(
            html`<hcm-empty-state icon="pending_actions" text="No jobs yet." hint="Jobs start with an import.">
                <button type="button">Start import</button>
            </hcm-empty-state>`,
        );

        const lines = [...(element.shadowRoot?.querySelectorAll('p') ?? [])].map((line) => line.textContent);
        expect(lines).toEqual(['No jobs yet.', 'Jobs start with an import.']);
        expect(element.shadowRoot?.querySelector('p.hint')?.textContent).toBe('Jobs start with an import.');
        expect(element.querySelector('button')?.textContent).toBe('Start import');
        expect(await axeViolations(element)).toEqual([]);

        element.hint = '';
        await element.updateComplete;
        expect(element.shadowRoot?.querySelector('p.hint')).toBeNull();
        expect(element.shadowRoot?.querySelectorAll('p').length).toBe(1);
    });
});
