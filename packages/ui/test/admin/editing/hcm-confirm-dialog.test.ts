import { axeViolations } from '@hcm/test-support/axe';
import { html, render } from 'lit';
import { userEvent } from 'vitest/browser';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { defineHcmConfirmDialog, HCM_CONFIRM_DIALOG_TAG, type HcmConfirmDialog } from '../../../src/admin/editing/hcm-confirm-dialog.js';
import type { HcmDialog } from '../../../src/components/dialog.js';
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

async function mount(template: ReturnType<typeof html>): Promise<HcmConfirmDialog> {
    installFonts(document, '/packages/ui/fonts/');
    const host = document.createElement('div');
    host.style.inlineSize = '800px';
    host.style.blockSize = '800px';
    document.body.append(host);
    applyTheme(host, BASELINE_THEME, 'light', false);
    hosts.push(host);
    render(template, host);
    const element = host.firstElementChild as HcmConfirmDialog;
    await settle(element);
    return element;
}

function inside<T extends Element>(element: Element, selector: string): T {
    const found = element.shadowRoot?.querySelector<T>(selector);
    if (found === null || found === undefined) {
        throw new Error(`missing ${selector}`);
    }
    return found;
}

function focusedLabel(): string {
    const active = deepActiveElement(document);
    const root = active?.getRootNode();
    const target = root instanceof ShadowRoot ? root.host : active;
    return target?.textContent.trim() ?? '';
}

describe('<hcm-confirm-dialog>', () => {
    beforeAll(() => {
        defineHcmConfirmDialog();
    });

    afterEach(() => {
        for (const host of hosts.splice(0)) {
            clearTheme(host);
        }
        document.body.replaceChildren();
    });

    it('happyPath_opensWithFocusOnCancelUsesCustomCloseLabelAndConfirms', async () => {
        const element = await mount(
            html`<hcm-confirm-dialog
                destructive
                headline="Delete photo?"
                body="This cannot be undone."
                confirm-label="Delete"
                cancel-label="Keep"
                close-label="Close"
            ></hcm-confirm-dialog>`,
        );
        const events: string[] = [];
        const leakedClose: string[] = [];
        element.addEventListener('hcm-confirm', () => events.push('confirm'));
        element.addEventListener('hcm-cancel', () => events.push('cancel'));
        element.parentElement?.addEventListener('hcm-close', () => leakedClose.push('close'));

        element.open = true;
        await settle(element);
        const focused = focusedLabel();
        const innerDialog = inside<HcmDialog>(element, 'hcm-dialog');
        const violations = await axeViolations(element);

        inside<HTMLElement>(element, '.confirm').click();
        await settle(element);

        expect(HCM_CONFIRM_DIALOG_TAG).toBe('hcm-confirm-dialog');
        expect(innerDialog.closeLabel).toBe('Close');
        expect(inside(element, 'p').textContent).toBe('This cannot be undone.');
        expect(focused).toBe('Keep');
        expect(violations).toEqual([]);
        expect(events).toEqual(['confirm']);
        expect(leakedClose).toEqual([]);
        expect(element.destructive).toBe(true);
    });

    it('happyPath_fallsBackToCancelLabelWhenCloseLabelIsEmptyAndIgnoresNonOpenUpdates', async () => {
        const element = await mount(
            html`<hcm-confirm-dialog
                headline="Archive item?"
                body="It moves to the archive."
                confirm-label="Archive"
                cancel-label="Cancel"
            ></hcm-confirm-dialog>`,
        );
        const innerDialog = inside<HcmDialog>(element, 'hcm-dialog');

        expect(innerDialog.closeLabel).toBe('Cancel');
        expect(element.open).toBe(false);

        element.headline = 'Archive this item?';
        await settle(element);
        expect(innerDialog.headline).toBe('Archive this item?');

        element.open = true;
        await settle(element);
        element.open = false;
        await settle(element);
        expect(element.open).toBe(false);
    });

    it('badPath_cancelButtonEscapeAndCloseButtonAllEmitCancel', async () => {
        const element = await mount(
            html`<hcm-confirm-dialog
                headline="Cancel this job?"
                body="It stops at its next step."
                confirm-label="Cancel job"
                cancel-label="Keep it running"
                close-label="Close"
            ></hcm-confirm-dialog>`,
        );
        const events: string[] = [];
        element.addEventListener('hcm-cancel', () => events.push('cancel'));
        element.addEventListener('hcm-confirm', () => events.push('confirm'));

        element.open = true;
        await settle(element);
        inside<HTMLElement>(element, '.cancel').click();
        element.open = false;
        await settle(element);

        element.open = true;
        await settle(element);
        await userEvent.keyboard('{Escape}');
        element.open = false;
        await settle(element);

        element.open = true;
        await settle(element);
        inside<HTMLElement>(inside<HcmDialog>(element, 'hcm-dialog'), 'hcm-icon-button').click();
        await settle(element);

        expect(events).toEqual(['cancel', 'cancel', 'cancel']);
    });
});
