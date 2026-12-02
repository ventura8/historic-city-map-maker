// The Statistics view's live styles: stat cards, bar fills, empty grids and skeletons.
import { html, LitElement, type TemplateResult } from 'lit';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { statisticsLiveStyles } from '../../../src/admin/crashes/statistics-live-styles.js';
import { applyTheme, clearTheme } from '../../../src/theme/apply.js';
import { BASELINE_THEME } from '../../../src/theme/baseline.js';

class StatisticsLiveStylesProbe extends LitElement {
    static override readonly styles = [statisticsLiveStyles];

    override render(): TemplateResult {
        return html`
            <div class="statistics">
                <div class="grid" id="empty-grid"></div>
                <div class="stat" id="stat-card"></div>
                <div class="bar-track">
                    <span class="bar-fill" id="bar-fill" style="--hcm-bar: 50%"></span>
                </div>
                <div class="skeleton stat" id="skeleton-stat"></div>
            </div>
        `;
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

async function probe(): Promise<StatisticsLiveStylesProbe> {
    applyTheme(document.documentElement, BASELINE_THEME, 'light', false);
    const element = document.body.appendChild(document.createElement(TAG) as StatisticsLiveStylesProbe);
    hosts.push(element);
    await element.updateComplete;
    return element;
}

describe('statisticsLiveStyles', () => {
    beforeAll(() => {
        if (customElements.get(TAG) === undefined) {
            customElements.define(TAG, StatisticsLiveStylesProbe);
        }
    });

    it('happyPath_exportsCssResultWithStatBarAndSkeletonRules', async () => {
        expect(statisticsLiveStyles.cssText).toContain('.statistics .stat');
        expect(statisticsLiveStyles.cssText).toContain('prefers-reduced-motion: reduce');

        const element = await probe();
        const root = element.shadowRoot;
        const barFill = root?.getElementById('bar-fill');
        const skeleton = root?.getElementById('skeleton-stat');

        expect(barFill).not.toBeNull();
        expect(getComputedStyle(barFill as HTMLElement).minInlineSize).toBe('4px');
        expect(skeleton).not.toBeNull();
        expect(getComputedStyle(skeleton as HTMLElement).blockSize).toBe('96px');
    });

    it('badPath_hidesEmptyGridContainer', async () => {
        const element = await probe();
        const emptyGrid = element.shadowRoot?.getElementById('empty-grid');

        expect(emptyGrid).not.toBeNull();
        expect(getComputedStyle(emptyGrid as HTMLElement).display).toBe('none');
    });
});
