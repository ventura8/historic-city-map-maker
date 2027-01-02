/**
 * The admin's shared M3 Expressive rules (docs/research/M3-expressive-audit.md, AC and AW findings) as the browser computes them:
 * the chosen, the ticked and the plain row of a list, a multi-line field, a disclosure's row and a native button that looks like
 * the kit's.
 */
import { LitElement, html, type TemplateResult } from 'lit';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';

import { buttonStyles } from '../../../src/components/button-styles.js';
import { editingStyles } from '../../../src/admin/editing/editing-styles.js';
import { cleanup, fixture, shadowPart } from '../../helpers.js';

class EditingHost extends LitElement {
    static override readonly styles = [...editingStyles, ...buttonStyles];

    override render(): TemplateResult {
        return html`<ul class="rows">
                <li data-plain>
                    <button class="row" aria-current="false"><span class="row-detail">1</span></button>
                </li>
                <li data-chosen>
                    <button class="row" aria-current="true"><span class="row-detail">2</span></button>
                </li>
                <li data-ticked>
                    <span class="check"><input type="checkbox" checked aria-label="3" /></span><a class="row" href="#3">3</a>
                </li>
                <li data-last><a class="row" href="#4" aria-current="page">4</a></li>
            </ul>
            <div class="field"><label for="text">5</label><textarea id="text"></textarea></div>
            <details>
                <summary>6</summary>
                <p>7</p>
            </details>
            <a class="button interactive touch-target" href="#8">8</a>
            <button class="button text interactive touch-target" disabled>9</button>`;
    }
}

const SECONDARY = 'var(--md-sys-color-secondary-container)';

/** A colour token as the browser computes it in `host`. */
function colourOf(host: EditingHost, value: string): string {
    const probe = document.createElement('span');
    probe.style.backgroundColor = value;
    host.renderRoot.append(probe);
    const colour = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return colour;
}

describe('the shared rows, fields, disclosures and native buttons', () => {
    beforeAll(() => {
        customElements.define('editing-host', EditingHost);
    });
    afterEach(cleanup);

    it('happyPath_theChosenRowIsOneLargeCorneredShapeWhateverItsControl', async () => {
        const host = await fixture<EditingHost>(html`<editing-host></editing-host>`);
        const chosen = colourOf(host, SECONDARY);

        for (const name of ['chosen', 'last']) {
            const style = getComputedStyle(shadowPart(host, `[data-${name}]`));
            expect([style.backgroundColor, style.borderTopLeftRadius]).toEqual([chosen, '16px']);
        }
        const detail = shadowPart(host, '[data-chosen] .row-detail');
        expect(getComputedStyle(detail).color).toBe(colourOf(host, 'var(--md-sys-color-on-secondary-container)'));
    });

    it('happyPath_aTickedRowIsTintedAndKeepsTheListsCorners', async () => {
        const host = await fixture<EditingHost>(html`<editing-host></editing-host>`);

        const ticked = getComputedStyle(shadowPart(host, '[data-ticked]'));
        expect([ticked.backgroundColor, ticked.borderTopLeftRadius]).toEqual([colourOf(host, SECONDARY), '4px']);
        // 2:1 in high contrast with the primary colour: the box takes the tinted row's text colour.
        expect(getComputedStyle(shadowPart(host, '[data-ticked] input')).backgroundColor).toBe(
            colourOf(host, 'var(--md-sys-color-on-secondary-container)'),
        );
    });

    it('badPath_aRowThatIsNotTheChosenOneIsPlain', async () => {
        const host = await fixture<EditingHost>(html`<editing-host></editing-host>`);

        const plain = shadowPart(host, '[data-plain]');
        expect(getComputedStyle(plain).backgroundColor).toBe(colourOf(host, 'var(--md-sys-color-surface-container)'));
        const row = shadowPart(host, '[data-plain] .row');
        expect([getComputedStyle(row).backgroundColor, getComputedStyle(row).borderStyle]).toEqual(['rgba(0, 0, 0, 0)', 'none']);
        await userEvent.hover(row);
        expect(getComputedStyle(row).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
    });

    it('happyPath_aLongTextHasRoomAndADisclosureTurnsItsChevron', async () => {
        const host = await fixture<EditingHost>(html`<editing-host></editing-host>`);

        const text = getComputedStyle(shadowPart(host, 'textarea'));
        expect([text.minHeight, text.paddingTop, text.resize]).toEqual(['96px', '12px', 'vertical']);
        const summary = shadowPart(host, 'summary');
        expect(summary.getBoundingClientRect().height).toBe(48);
        expect(getComputedStyle(summary, '::after').rotate).toBe('none');
        summary.click();
        await new Promise(requestAnimationFrame);
        for (const animation of summary.getAnimations({ subtree: true })) {
            animation.finish();
        }
        expect(getComputedStyle(summary, '::after').rotate).toBe('180deg');
    });

    it('happyPath_aLinkAndASubmitButtonLookLikeTheKitsButton', async () => {
        const host = await fixture<EditingHost>(html`<editing-host></editing-host>`);

        const link = shadowPart(host, 'a.button');
        const style = getComputedStyle(link);
        expect([link.getBoundingClientRect().height, style.borderTopLeftRadius, style.textDecorationLine]).toEqual([40, '20px', 'none']);
        expect(style.color).toBe(colourOf(host, 'var(--md-sys-color-on-primary)'));
        const off = getComputedStyle(shadowPart(host, 'button.button'));
        expect(off.color).toBe(colourOf(host, 'color-mix(in srgb, var(--md-sys-color-on-surface) 38%, transparent)'));
    });
});
