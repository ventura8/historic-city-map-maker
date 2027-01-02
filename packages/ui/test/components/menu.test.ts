import { html } from 'lit';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defineHcmMenu, HcmMenu } from '../../src/components/menu.js';
import { cleanup, fixture, part, press, typed } from '../helpers.js';

defineHcmMenu();

async function openMenu(): Promise<{ box: HTMLElement; menu: HcmMenu }> {
    const box = await fixture<HTMLElement>(
        html`<div>
            <button>Open</button>
            <hcm-menu popover="auto" role="menu">
                <button role="menuitem">First</button>
                <button role="menuitem" disabled>Unavailable</button>
                <button role="menuitem">Last</button>
            </hcm-menu>
        </div>`,
    );
    const menu = typed(part(box, 'hcm-menu'), HcmMenu);
    await menu.updateComplete;
    const toggled = new Promise((resolve) => {
        menu.addEventListener('toggle', resolve, { once: true });
    });
    menu.showPopover();
    await toggled;
    return { box, menu };
}

describe('native action menu', () => {
    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
    });

    it('happyPath_keyboardSkipsDisabledActionsAndReturnsFocusOnEscape', async () => {
        const { box, menu } = await openMenu();
        const first = part(menu, 'button');
        const last = part(menu, 'button:last-child');
        expect(document.activeElement).toBe(first);
        press(first, 'ArrowUp');
        expect(document.activeElement).toBe(last);
        press(last, 'Home');
        expect(document.activeElement).toBe(first);
        press(first, 'End');
        expect(document.activeElement).toBe(last);
        press(last, 'ArrowDown');
        expect(document.activeElement).toBe(first);
        expect(press(first, 'x').defaultPrevented).toBe(false);
        press(first, 'Escape');
        expect(menu.matches(':popover-open')).toBe(false);
        expect(document.activeElement).toBe(part(box, 'button'));
    });

    it('happyPath_tabClosesWithoutPreventingNormalFocusNavigation', async () => {
        const { menu } = await openMenu();
        expect(press(part(menu, 'button'), 'Tab').defaultPrevented).toBe(false);
        expect(menu.matches(':popover-open')).toBe(false);
    });
});

describe('native action menu positioning', () => {
    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
    });

    it('happyPath_withoutAnchorSupportRepositionsAboveABottomEdgeOpener', async () => {
        vi.spyOn(CSS, 'supports').mockReturnValue(false);
        const { box, menu } = await openMenu();
        const opener = part(box, 'button');
        vi.spyOn(opener, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, window.innerHeight - 20, 100, 20));
        window.dispatchEvent(new Event('resize'));
        expect(menu.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight - 20);
        expect(Number.parseFloat(menu.style.left)).toBeGreaterThanOrEqual(0);
        vi.spyOn(opener, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 0, 100, 20));
        window.dispatchEvent(new Event('scroll'));
        expect(menu.style.top).toBe('20px');
        menu.hidePopover();
        menu.dispatchEvent(new Event('toggle'));
        const previous = menu.style.top;
        vi.spyOn(opener, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 100, 100, 20));
        window.dispatchEvent(new Event('resize'));
        expect(menu.style.top).toBe(previous);
    });

    it.each([
        ['near its left edge', 10, 'left'],
        ['near its right edge', 280, 'right'],
    ] as const)('happyPath_aMenuStaysInItsButtonsPane_%s', async (_, offset, side) => {
        const { box, menu } = await openMenu();
        menu.hidePopover();
        box.style.cssText = 'position: fixed; top: 0; left: 60px; width: 330px; height: 300px; overflow: auto';
        const button = part(box, 'button');
        button.style.cssText = `position: absolute; top: 20px; left: ${String(offset)}px; width: 40px`;
        menu.showPopover({ source: button });
        await Promise.all(menu.getAnimations().map((animation) => animation.finished));

        expect(menu.dataset['opens']).toBe(side === 'left' ? 'right' : 'left');
        expect(menu.getBoundingClientRect()[side]).toBeCloseTo(button.getBoundingClientRect()[side], 0);
    });

    it('badPath_aMenuLongerThanTheWindowScrollsToItsLastRow_andAWrappedRowKeepsItsPadding', async () => {
        const rows = Array.from(
            { length: 60 },
            (_, index) => html`<button role="menuitem">${index === 1 ? 'A long name '.repeat(9) : index}</button>`,
        );
        const box = await fixture<HTMLElement>(
            html`<div><button>Open</button><hcm-menu popover="auto" role="menu">${rows}</hcm-menu></div>`,
        );
        const menu = typed(part(box, 'hcm-menu'), HcmMenu);
        const toggled = new Promise((resolve) => {
            menu.addEventListener('toggle', resolve, { once: true });
        });
        menu.showPopover();
        await toggled;
        await Promise.all(menu.getAnimations().map((animation) => animation.finished));
        press(part(menu, 'button'), 'End');

        const last = part(menu, 'button:last-child');
        expect(document.activeElement).toBe(last);
        expect(menu.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight);
        expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(menu.getBoundingClientRect().bottom);
        const long = part(menu, 'button:nth-child(2)');
        const text = document.createRange();
        text.selectNodeContents(long);
        expect(text.getBoundingClientRect().top - long.getBoundingClientRect().top).toBeGreaterThanOrEqual(8);
        expect(part(menu, 'button').getBoundingClientRect().height).toBe(48);
    });

    it('badPath_anEmptyUnanchoredMenuCanStillClose', async () => {
        vi.spyOn(CSS, 'supports').mockReturnValue(false);
        const menu = await fixture<HcmMenu>(html`<hcm-menu popover="auto" role="menu"></hcm-menu>`);
        const toggled = new Promise((resolve) => {
            menu.addEventListener('toggle', resolve, { once: true });
        });
        menu.showPopover();
        await toggled;
        press(menu, 'ArrowDown');
        expect(menu.matches(':popover-open')).toBe(true);
        expect(menu.style.top).toBe('');
        press(menu, 'Escape');
        expect(menu.matches(':popover-open')).toBe(false);
    });

    it('badPath_itsButtonScrolledOutOfViewClosesIt', async () => {
        const { box, menu } = await openMenu();
        box.style.cssText = 'height: 60px; overflow: auto;';
        box.append(Object.assign(document.createElement('p'), { style: 'height: 900px' }));
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        expect(menu.matches(':popover-open')).toBe(true);
        box.scrollTop = 500;
        await vi.waitFor(() => {
            expect(menu.matches(':popover-open')).toBe(false);
        });
    });
});
