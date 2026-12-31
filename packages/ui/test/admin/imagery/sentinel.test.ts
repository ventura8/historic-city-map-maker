import { render } from 'lit';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ImageryContext } from '../../../src/admin/imagery/context.js';
import { sentinelYears } from '../../../src/admin/imagery/sentinel.js';
import { imageryState } from './fixtures.js';

function years(intents: ImageryContext['intents'], readOnly = false) {
    const go = vi.fn();
    const context: ImageryContext = {
        locale: 'en',
        view: imageryState(),
        intents,
        readOnly,
        go,
        href: () => '#/imagery',
        ask: vi.fn(),
        refresh: vi.fn(),
        focusDetail: vi.fn(),
        showMap: vi.fn(),
    };
    const host = document.createElement('div');
    render(sentinelYears(context), host);
    return { host, go };
}

describe('Sentinel summer year choices', () => {
    afterEach(() => vi.useRealTimers());

    it('happyPath_offersEveryAvailableYearAndOpensTheReturnedVersion', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-10-01T00:00:00Z'));
        const importSentinel = vi.fn().mockResolvedValue('summer-version');
        const { host, go } = years({ importSentinel } as unknown as ImageryContext['intents']);
        const buttons = host.querySelectorAll('hcm-button');
        expect(buttons).toHaveLength(12);
        expect(buttons[0]?.textContent).toContain('2026');
        expect(buttons[11]?.textContent).toContain('2015');
        buttons[11]?.dispatchEvent(new MouseEvent('click'));
        await Promise.resolve();
        expect(importSentinel).toHaveBeenCalledWith(2015);
        expect(go).toHaveBeenCalledWith(['version', 'summer-version']);
    });

    it.each([null, { importSentinel: () => Promise.resolve(null) }])('badPath_withoutAVersionThePageDoesNotNavigate', async (intents) => {
        const { host, go } = years(intents as ImageryContext['intents']);
        host.querySelector('hcm-button')?.dispatchEvent(new MouseEvent('click'));
        await Promise.resolve();
        expect(go).not.toHaveBeenCalled();
    });

    it('badPath_readOnlyUsersCannotRequestAYear', () => {
        const { host } = years(null, true);
        expect(host.querySelectorAll('hcm-button:not([disabled])')).toHaveLength(0);
        expect(host.querySelectorAll('hcm-button[disabled]').length).toBeGreaterThan(0);
    });
});
