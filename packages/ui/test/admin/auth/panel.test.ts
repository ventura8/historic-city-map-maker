import { html, type TemplateResult } from 'lit';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { AdminPanel, issueTemplate } from '../../../src/admin/auth/panel.js';
import { adminState, cleanup, deep, defineAll, FakeAdminApp, mount } from '../shell/fake-app.js';

class PanelProbe extends AdminPanel {
    protected override render(): TemplateResult {
        return this.otherAccount('en');
    }
}

describe('shared admin auth panel', () => {
    beforeAll(() => {
        defineAll();
        customElements.define('hcm-test-auth-panel', PanelProbe);
    });
    afterEach(cleanup);

    it('renders no alert when there is no issue', async () => {
        const host = await mount(html`<div>${issueTemplate('en', null)}</div>`);

        expect(host.querySelector('[role="alert"]')).toBeNull();
    });

    it('announces the translated issue as an alert', async () => {
        const host = await mount(html`<div>${issueTemplate('en', { key: 'adminShell.oauth.popupClosed' })}</div>`);
        const alert = deep(host, '[role="alert"]');

        expect(alert.textContent).toContain('The Google window closed before the end.');
        expect(deep(alert, 'hcm-icon').getAttribute('name')).toBe('error');
    });

    it('signs out through the attached app when switching accounts', async () => {
        const app = new FakeAdminApp(adminState());
        const panel = await mount<PanelProbe>(html`<hcm-test-auth-panel .app=${app}></hcm-test-auth-panel>`);
        const button = deep(panel, 'hcm-button');

        expect(button.textContent).toBe('Use another Google account');
        button.click();

        expect(app.named('signOut')).toHaveLength(1);
    });

    it('allows the account action before an app is attached', async () => {
        const panel = await mount<PanelProbe>(html`<hcm-test-auth-panel></hcm-test-auth-panel>`);

        expect(panel.app).toBeNull();
        expect(panel.state).toBeNull();
        expect(() => deep(panel, 'hcm-button').click()).not.toThrow();
    });
});
