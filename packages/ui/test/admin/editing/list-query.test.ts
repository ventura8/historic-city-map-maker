/**
 * `ListQuery` (`packages/ui/src/admin/editing/list-query.ts`, owner 2026-11-28): a page's filter keeps the rows whose
 * fields match the typed query, draws its host again, and says "no matches" when none is left.
 */
import { html, LitElement, type TemplateResult } from 'lit';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { ListQuery } from '../../../src/admin/editing/list-query.js';
import { cleanup, deep, deepText, defineAll, mount, updated } from '../shell/fake-app.js';

const ROWS = ['București 1982', 'Bacău 1966'] as const;

class ListQueryHost extends LitElement {
    readonly query = new ListQuery<string>(this, (row) => [row]);

    override render(): TemplateResult {
        return html`${this.query.box('en', ROWS)}
            <ul>
                ${this.query.keep(ROWS).map((row) => html`<li>${row}</li>`)}
            </ul>`;
    }
}

describe('ListQuery', () => {
    beforeAll(() => {
        defineAll();
        customElements.define('list-query-host', ListQueryHost);
    });
    afterEach(() => {
        cleanup();
        history.replaceState(null, '', location.pathname);
    });

    it('happyPath_aTypedWordKeepsItsRowsAndDrawsAgain', async () => {
        const host = await mount<ListQueryHost>(html`<list-query-host></list-query-host>`);
        expect(host.query.keep(ROWS)).toEqual(ROWS);

        deep(host, 'hcm-list-filter').dispatchEvent(new CustomEvent('hcm-filter', { detail: { query: 'bucuresti' } }));
        await updated(host);
        expect([...host.renderRoot.querySelectorAll('li')].map((row) => row.textContent)).toEqual(['București 1982']);
    });

    it('badPath_noRowMatchesSaysSo', async () => {
        const host = await mount<ListQueryHost>(html`<list-query-host></list-query-host>`);

        deep(host, 'hcm-list-filter').dispatchEvent(new CustomEvent('hcm-filter', { detail: { query: 'cluj' } }));
        await updated(host);
        expect(host.renderRoot.querySelectorAll('li')).toHaveLength(0);
        expect(deepText(host)).toContain('Nothing in the list matches “cluj”.');
    });
});
