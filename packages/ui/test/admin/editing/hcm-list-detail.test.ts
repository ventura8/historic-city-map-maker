import { html, render } from 'lit';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { defineHcmListDetail, type HcmListDetail } from '../../../src/admin/editing/hcm-list-detail.js';
import { deepActiveElement } from '../../../src/components/focus.js';
import { installFonts } from '../../../src/fonts/font-faces.js';
import { applyTheme, clearTheme } from '../../../src/theme/apply.js';
import { BASELINE_THEME } from '../../../src/theme/baseline.js';

const hosts: HTMLElement[] = [];

async function settle(element: Element): Promise<void> {
    for (let round = 0; round < 4; round += 1) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        await (element as Partial<{ updateComplete: Promise<unknown> }>).updateComplete;
    }
}

async function mountBox(
    template: ReturnType<typeof html>,
    width: number,
    height = 800,
): Promise<{ host: HTMLElement; element: HcmListDetail }> {
    installFonts(document, '/packages/ui/fonts/');
    const host = document.createElement('div');
    host.style.inlineSize = `${String(width)}px`;
    host.style.blockSize = `${String(height)}px`;
    document.body.append(host);
    applyTheme(host, BASELINE_THEME, 'light', false);
    hosts.push(host);
    render(template, host);
    const element = host.firstElementChild as HcmListDetail;
    await settle(element);
    return { host, element };
}

describe('<hcm-list-detail> edge cases', () => {
    beforeAll(() => {
        defineHcmListDetail();
    });

    afterEach(() => {
        for (const host of hosts.splice(0)) {
            clearTheme(host);
        }
        document.body.replaceChildren();
    });

    it('happyPath_slottedHeadingItselfReceivesFocusWhenDetailOpens', async () => {
        const { element } = await mountBox(
            html`<hcm-list-detail>
                <h2 slot="detail" tabindex="-1" data-detail-heading>Direct heading</h2>
            </hcm-list-detail>`,
            1000,
        );

        element.detailKey = 'direct';
        element.detail = true;
        await settle(element);

        expect(deepActiveElement(document)?.textContent).toBe('Direct heading');
    });

    it('happyPath_resizingUpdatesWindowAndHeightClassesOnlyWhenClassChanges', async () => {
        const { host, element } = await mountBox(
            html`<hcm-list-detail split-from="large" detail detail-key="j1">
                <div slot="list">List</div>
                <div slot="detail"><h2 tabindex="-1" data-detail-heading>Detail</h2></div>
            </hcm-list-detail>`,
            1000,
            800,
        );

        expect(element.split).toBe(false);
        expect(element.getAttribute('window-class')).toBe('expanded');
        expect(element.getAttribute('height-class')).toBe('medium');

        // Same widthClass and heightClass: no class change.
        host.style.inlineSize = '1020px';
        await settle(element);
        expect(element.getAttribute('window-class')).toBe('expanded');

        // Different widthClass: splits at large (1200 px).
        host.style.inlineSize = '1280px';
        await settle(element);
        expect(element.split).toBe(true);
        expect(element.getAttribute('window-class')).toBe('large');

        // Different heightClass only.
        host.style.blockSize = '400px';
        await settle(element);
        expect(element.getAttribute('height-class')).toBe('compact');
        expect(element.split).toBe(true);
    });

    it('happyPath_waitingObserverIgnoresNonHeadingMutationsUntilHeadingArrives', async () => {
        const { element } = await mountBox(html`<hcm-list-detail><div slot="detail" id="pending"></div></hcm-list-detail>`, 1000);

        element.detailKey = 'slow';
        element.detail = true;
        await settle(element);

        const container = document.querySelector('#pending');
        container?.append(document.createElement('p'));
        await settle(element);
        expect(deepActiveElement(document)).toBe(document.body);

        const heading = Object.assign(document.createElement('h2'), { tabIndex: -1, textContent: 'Loaded' });
        heading.setAttribute('data-detail-heading', '');
        container?.append(heading);
        await settle(element);

        expect(deepActiveElement(document)).toBe(heading);
    });

    it('badPath_defaultPreventedEscapeDoesNotEmitBack', async () => {
        const { element } = await mountBox(
            html`<hcm-list-detail detail detail-key="a">
                <div slot="detail"><h2 tabindex="-1" data-detail-heading>Job a</h2></div>
            </hcm-list-detail>`,
            700,
        );
        const backs: string[] = [];
        element.addEventListener('hcm-back', () => backs.push('back'));
        const heading = document.querySelector<HTMLElement>('[data-detail-heading]');
        heading?.addEventListener('keydown', (event) => {
            event.preventDefault();
        });

        heading?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true }));

        expect(backs).toEqual([]);
    });
});
