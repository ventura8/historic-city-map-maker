// Replace existing layer's list, drawn in the page (2026-12-05: the native select's list never showed to a screenshot, and keys
// pressed while it was open went into it): a click and the keyboard open it and choose a layer.
import { axeViolations } from '@hcm/test-support/axe';
import { html } from 'lit';
import { afterEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';

import { defineArchiveElements } from '../../../src/admin/archive/define.js';
import { typedTo, type HcmLayerChoice, type LayerOption } from '../../../src/admin/archive/hcm-layer-choice.js';
import { cleanup, fixture } from '../../helpers.js';
import { deep, deepAll } from '../shell/fake-app.js';

await defineArchiveElements();

const OPTIONS: readonly LayerOption[] = [
    { value: '', label: 'None' },
    { value: 'plan-1911', label: 'Planul 1911, 1911' },
    { value: 'plan-1934', label: 'Planul 1934, 1934' },
    { value: 'actual-2000', label: 'Bucuresti actual, 2000' },
];

async function choice(value = '', disabled = false): Promise<{ element: HcmLayerChoice; chosen: string[] }> {
    const chosen: string[] = [];
    const element = await fixture<HcmLayerChoice>(
        html`<hcm-layer-choice
            .options=${OPTIONS}
            .value=${value}
            label="Replace existing layer"
            help="A sharper scan joins that layer"
            ?disabled=${disabled}
            @hcm-change=${(event: Event) => chosen.push((event as CustomEvent<{ value: string }>).detail.value)}
        ></hcm-layer-choice>`,
    );
    return { element, chosen };
}

function opened(element: HcmLayerChoice): boolean {
    return deep(element, 'button').getAttribute('aria-expanded') === 'true';
}

async function settle(element: HcmLayerChoice): Promise<void> {
    await element.updateComplete;
}

describe('<hcm-layer-choice>', () => {
    afterEach(cleanup);

    it('happyPath_aClickOpensTheListInThePageAndAClickChoosesALayer @S-A120-HAPPY-REPLACE-PICK', async () => {
        const { element, chosen } = await choice();
        const button = deep(element, 'button');

        expect(button.textContent).toContain('None');
        expect(deepAll(element, '[role="listbox"]')).toHaveLength(0);
        await userEvent.click(button);
        await settle(element);
        expect(opened(element)).toBe(true);
        expect(deepAll(element, '[role="option"]').map((option) => option.textContent.trim())).toEqual(OPTIONS.map((o) => o.label));
        expect(deep(element, '[role="option"][aria-selected="true"]').dataset['value']).toBe('');
        expect(await axeViolations(element)).toEqual([]);
        await userEvent.click(deep(element, '[data-value="plan-1934"]'));
        await settle(element);

        expect(chosen).toEqual(['plan-1934']);
        expect(opened(element)).toBe(false);
        expect(button.textContent).toContain('Planul 1934, 1934');
        expect(element.shadowRoot?.activeElement).toBe(button);
    });

    it('happyPath_theKeyboardOpensMovesAndChooses', async () => {
        const { element, chosen } = await choice('plan-1911');
        deep(element, 'button').focus();

        await userEvent.keyboard('{ArrowDown}');
        await settle(element);
        expect(opened(element)).toBe(true);
        expect(deep(element, '[data-active]').dataset['value']).toBe('plan-1911');
        await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
        await settle(element);
        expect(deep(element, '[data-active]').dataset['value']).toBe('actual-2000');
        await userEvent.keyboard('{Home}{End}{ArrowUp}');
        await settle(element);
        expect(deep(element, 'button').getAttribute('aria-activedescendant')).toBe('option-2');
        await userEvent.keyboard('{Enter}');
        await settle(element);
        expect(chosen).toEqual(['plan-1934']);
        expect(opened(element)).toBe(false);

        await userEvent.keyboard('{Enter}');
        await settle(element);
        expect(opened(element)).toBe(true);
        await userEvent.keyboard('b');
        await settle(element);
        expect(deep(element, '[data-active]').dataset['value']).toBe('actual-2000');
        await userEvent.keyboard(' ');
        await settle(element);
        expect(chosen).toEqual(['plan-1934', 'actual-2000']);
        expect(opened(element)).toBe(false);
    });

    it('badPath_escapeLeavingOrTheSameLayerChangeNothing @S-A120-BAD-REPLACE-PICK', async () => {
        const { element, chosen } = await choice('plan-1911');
        const button = deep(element, 'button');

        await userEvent.click(button);
        await settle(element);
        await userEvent.keyboard('{Escape}');
        await settle(element);
        expect(opened(element)).toBe(false);
        await userEvent.keyboard('{ArrowUp}');
        await settle(element);
        await userEvent.keyboard('x{Tab}');
        await settle(element);
        expect(opened(element)).toBe(false);
        await userEvent.click(button);
        await settle(element);
        await userEvent.click(deep(element, '[data-value="plan-1911"]'));
        await settle(element);
        await userEvent.click(button);
        await settle(element);
        await userEvent.click(button);
        await settle(element);

        expect(opened(element)).toBe(false);
        expect(chosen).toEqual([]);
        expect(button.textContent).toContain('Planul 1911, 1911');
    });

    it('badPath_aReadOnlyPageNeverOpensTheList', async () => {
        const { element } = await choice('', true);

        expect((deep(element, 'button') as HTMLButtonElement).disabled).toBe(true);
        expect(element.hasAttribute('disabled')).toBe(true);
        expect(deepAll(element, '[role="listbox"]')).toHaveLength(0);
    });

    it('aTypedLetterJumpsToTheNextLayerStartingWithIt', () => {
        expect(typedTo(OPTIONS, 0, 'P')).toBe(1);
        expect(typedTo(OPTIONS, 1, 'p')).toBe(2);
        expect(typedTo(OPTIONS, 2, 'p')).toBe(1);
        expect(typedTo(OPTIONS, 2, 'z')).toBe(2);
        expect(typedTo([], 0, 'a')).toBe(0);
    });
});
