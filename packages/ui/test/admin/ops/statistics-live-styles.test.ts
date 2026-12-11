// The Statistics view's live sections' styles: stat cards, bar tracks, error badges, and the empty-grid guard.
import { css, html, LitElement, type TemplateResult } from 'lit';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { statisticsLiveStyles } from '../../../src/admin/crashes/statistics-live-styles.js';
import { applyTheme, clearTheme } from '../../../src/theme/apply.js';
import { BASELINE_THEME } from '../../../src/theme/baseline.js';

class StatisticsStylesProbe extends LitElement {
    static override readonly styles = [
        statisticsLiveStyles,
        css`
            :host {
                display: block;
            }
        `,
    ];

    override render(): TemplateResult {
        return html`<div class="statistics">
            <div id="empty-grid" class="grid"></div>
            <ul class="stats">
                <li id="stat-card" class="stat">
                    <span class="stat-label">Visitors</span>
                    <span class="stat-value">42</span>
                </li>
            </ul>
            <span class="bar-track"><span id="bar-fill" class="bar-fill"></span></span>
            <span id="error-badge" class="badge">3</span>
        </div>`;
    }
}

const TAG = 'hcm-test-statistics-live-styles-probe';

const hosts: HTMLElement[] = [];

afterEach(() => {
    for (const host of hosts.splice(0)) {
        host.remove();
    }
    clearTheme(document.documentElement);
});

/** Mount the probe with the baseline light theme applied. */
async function probe(): Promise<StatisticsStylesProbe> {
    applyTheme(document.documentElement, BASELINE_THEME, 'light', false);
    const element = document.body.appendChild(document.createElement(TAG) as StatisticsStylesProbe);
    hosts.push(element);
    await element.updateComplete;
    return element;
}

/** Resolve a theme token to its computed `rgb(...)` colour inside the probe's shadow root. */
function resolved(element: HTMLElement, token: string): string {
    const swatch = document.createElement('span');
    element.shadowRoot?.append(swatch);
    swatch.style.color = `var(${token})`;
    const colour = getComputedStyle(swatch).color;
    swatch.remove();
    return colour;
}

describe('statisticsLiveStyles', () => {
    beforeAll(() => {
        if (customElements.get(TAG) === undefined) {
            customElements.define(TAG, StatisticsStylesProbe);
        }
    });

    it('happyPath_stylesStatCardsBarsAndErrorBadgesWithThemeTokens', async () => {
        const element = await probe();
        const stat = element.shadowRoot?.querySelector<HTMLElement>('#stat-card');
        const barFill = element.shadowRoot?.querySelector<HTMLElement>('#bar-fill');
        const badge = element.shadowRoot?.querySelector<HTMLElement>('#error-badge');

        expect(stat).not.toBeNull();
        expect(barFill).not.toBeNull();
        expect(badge).not.toBeNull();
        expect(getComputedStyle(stat as HTMLElement).display).toBe('flex');
        expect(getComputedStyle(stat as HTMLElement).backgroundColor).toBe(resolved(element, '--md-sys-color-surface-container'));
        expect(getComputedStyle(barFill as HTMLElement).minInlineSize).toBe('4px');
        expect(getComputedStyle(badge as HTMLElement).backgroundColor).toBe(resolved(element, '--md-sys-color-error'));
        expect(getComputedStyle(badge as HTMLElement).color).toBe(resolved(element, '--md-sys-color-on-error'));
    });

    it('badPath_hidesAnEmptyGridSoItLeavesNoBlankGap', async () => {
        const element = await probe();
        const emptyGrid = element.shadowRoot?.querySelector<HTMLElement>('#empty-grid');

        expect(emptyGrid).not.toBeNull();
        expect(getComputedStyle(emptyGrid as HTMLElement).display).toBe('none');
    });
});
