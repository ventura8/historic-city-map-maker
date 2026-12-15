import { render } from 'lit';
import { describe, expect, it, vi } from 'vitest';

import { guardBanner, moneyText } from '../../../src/admin/imagery/guard-banner.js';
import type { GuardPort } from '../../../src/admin/imagery/guard-port.js';

function shown(guard: GuardPort | null, off = false, resume = vi.fn(), locale: 'ro' | 'en' = 'en'): HTMLElement {
    const host = document.createElement('div');
    render(guardBanner(locale, guard, { off, resume }), host);
    return host;
}

describe('the budget guard banner', () => {
    it('happyPath_formatsMoneyWithAndWithoutCurrency', () => {
        expect(moneyText('en', 12.5, 'USD')).toBe('$12.50');
        expect(moneyText('en', 12.5, null)).toBe('12.5');
        expect(moneyText('ro', 12.5, null)).toBe('12,5');
    });

    it('happyPath_rendersNothingWhenGuardIsMissingOrNotPaused', () => {
        expect(shown(null).querySelector('[data-state="guard-paused"]')).toBeNull();
        const green: GuardPort = { paused: false, costAmount: 1, budgetAmount: 10, currency: 'USD' };
        expect(shown(green).querySelector('[data-state="guard-paused"]')).toBeNull();
    });

    it('happyPath_showsCostBudgetAndResumeActionWhenPaused', () => {
        const resume = vi.fn();
        const paused: GuardPort = { paused: true, costAmount: 12.5, budgetAmount: 20, currency: 'USD' };
        const host = shown(paused, false, resume, 'en');

        const banner = host.querySelector('[data-state="guard-paused"]');
        expect(banner?.getAttribute('role')).toBe('status');
        expect(banner?.querySelector('p')?.textContent).toBe(
            'Processing paused: Google Cloud cost $12.50 of $20.00 this month. The public map works.',
        );

        const button = banner?.querySelector('hcm-button');
        expect(button?.hasAttribute('disabled')).toBe(false);
        expect(button?.textContent?.trim()).toBe('Resume processing');
        button?.dispatchEvent(new MouseEvent('click'));
        expect(resume).toHaveBeenCalledTimes(1);
    });

    it('badPath_fallsBackToPlainTextWhenAmountsAreMissingAndDisablesButtonWhenOff', () => {
        const missingCost: GuardPort = { paused: true, costAmount: null, budgetAmount: 20, currency: 'USD' };
        const missingBudget: GuardPort = { paused: true, costAmount: 12.5, budgetAmount: null, currency: 'USD' };

        const first = shown(missingCost, true, vi.fn(), 'en');
        expect(first.querySelector('p')?.textContent).toBe(
            'Processing is paused: the monthly budget was reached. The public map keeps working.',
        );
        expect(first.querySelector('hcm-button')?.hasAttribute('disabled')).toBe(true);

        const second = shown(missingBudget, false, vi.fn(), 'ro');
        expect(second.querySelector('p')?.textContent).toBe(
            'Procesarea e oprită: s-a atins bugetul lunar. Harta publică funcționează în continuare.',
        );
        expect(second.querySelector('hcm-button')?.textContent?.trim()).toBe('Reia procesarea');
    });
});
