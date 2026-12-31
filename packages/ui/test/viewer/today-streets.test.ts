import { render } from 'lit';
import { describe, expect, it } from 'vitest';

import { featuredSitesControl, todayStreetsControl } from '../../src/viewer/today-streets.js';
import { recordEvents } from '../helpers.js';

describe.each([
    [todayStreetsControl, 'hcm-today-streets'],
    [featuredSitesControl, 'hcm-featured-sites'],
] as const)('%s visibility control', (control, eventName) => {
    it('happyPath_forwardsTheRequestedVisibilityWithoutLeakingTheKitEvent', () => {
        const host = document.createElement('div');
        const events = recordEvents(host, eventName);
        const kitEvents = recordEvents(host, 'hcm-change');
        render(control(host, false, 'en'), host);
        const toggle = host.querySelector('hcm-switch');
        expect(toggle).not.toBeNull();
        toggle?.dispatchEvent(new CustomEvent('hcm-change', { bubbles: true, detail: { checked: true } }));
        expect(events).toEqual([{ checked: true }]);
        expect(kitEvents).toEqual([]);
    });

    it('badPath_anUnavailableOverlayHasNoSwitch', () => {
        const host = document.createElement('div');
        render(control(host, null, 'en'), host);
        expect(host.querySelector('hcm-switch')).toBeNull();
        expect(host.textContent).toBe('');
    });
});
