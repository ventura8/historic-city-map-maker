/**
 * The kit's M3 Expressive states that a computed value alone would not prove (docs/research/M3-expressive-audit.md): the corner
 * morph over its whole time, corners the browser does not shrink, disabled and hovered controls, and what opens with a motion.
 */
import { html, type TemplateResult } from 'lit';
import { afterEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { checkboxStyles } from '../../src/components/checkbox-styles.js';
import { defineUiKit } from '../../src/components/define.js';
import type { HcmDialog } from '../../src/components/dialog.js';
import { defineHcmListFilter } from '../../src/components/list-filter.js';
import { HcmMenu } from '../../src/components/menu.js';
import { radioStyles } from '../../src/components/radio-styles.js';
import { cleanup, fixture, part, shadowPart, typed } from '../helpers.js';

defineUiKit();
defineHcmListFilter();

const OPTIONS = [
    { value: 'a', label: 'Exterioare' },
    { value: 'b', label: 'Interioare' },
    { value: 'c', label: 'Culorile hărții' },
];

const CLEAR = 'rgba(0, 0, 0, 0)';

/** The top corners of `element` as they are computed, in px. */
function corners(element: Element): { left: number; right: number } {
    const style = getComputedStyle(element);
    return { left: Number.parseFloat(style.borderTopLeftRadius), right: Number.parseFloat(style.borderTopRightRadius) };
}

/** Changes the corner to `to` px and samples it over the whole transition, by seeking the animation (no wall clock). */
function sampleMorph(element: HTMLElement, to: number): number[] {
    expect(corners(element).left).toBeGreaterThan(to);
    element.style.borderRadius = `${String(to)}px`;
    const morph = element
        .getAnimations()
        .find((animation) => animation instanceof CSSTransition && animation.transitionProperty === 'border-top-left-radius');
    if (morph === undefined) {
        throw new Error('the corner does not animate');
    }
    morph.pause();
    const duration = Number(morph.effect?.getComputedTiming().duration);
    return Array.from({ length: 21 }, (_, index) => {
        morph.currentTime = (duration * index) / 20.01;
        return corners(element).left;
    });
}

/** `input` with the kit's check box and radio styles, in a themed host. */
async function input(template: TemplateResult): Promise<HTMLInputElement> {
    const box = await fixture<HTMLElement>(html`<div>${template}</div>`);
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`${checkboxStyles.cssText} ${radioStyles.cssText}`);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    return part(box, 'input') as HTMLInputElement;
}

/** The computed colour of a CSS `value` in `host`'s theme. */
function colourOf(host: Element, value: string): string {
    const probe = document.createElement('span');
    probe.style.backgroundColor = value;
    host.append(probe);
    const colour = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return colour;
}

const DIMMED = 'color-mix(in srgb, var(--md-sys-color-on-surface) 38%, transparent)';

describe('the corner morph', () => {
    afterEach(cleanup);

    it.each([
        ['hcm-button', html`<hcm-button>Retry</hcm-button>`, 8],
        ['hcm-icon-button', html`<hcm-icon-button icon="close" label="Close"></hcm-icon-button>`, 12],
        ['hcm-segmented-button', html`<hcm-segmented-button .options=${OPTIONS} value="a" label="Photos"></hcm-segmented-button>`, 8],
    ] as const)('happyPath_%s_movesFromAPillToItsPressedCornerAndNeverPastIt', async (_name, template, pressed) => {
        const control = shadowPart(await fixture(template), 'button');
        expect(corners(control)).toEqual({ left: 20, right: 20 });

        const samples = sampleMorph(control, pressed);

        expect(Math.min(...samples)).toBeGreaterThanOrEqual(pressed);
        expect(samples.toSorted((a, b) => b - a)).toEqual(samples);
        // A change the eye can follow: under way in the first quarter, not a pill for half the time.
        expect(samples[5]).toBeLessThan(18);
    });

    it.each([
        ['side by side', 600],
        ['wrapped or stacked', 170],
    ])('badPath_noSegmentHasACornerTheBrowserShrinks_%s', async (_name, width) => {
        const box = await fixture<HTMLElement>(
            html`<div><hcm-segmented-button .options=${OPTIONS} value="b" label="Photos"></hcm-segmented-button></div>`,
        );
        box.style.inlineSize = `${String(width)}px`;
        const group = part(box, 'hcm-segmented-button');
        await expect.poll(() => group.hasAttribute('stacked')).toBe(width < 300);
        for (const segment of group.shadowRoot?.querySelectorAll('button') ?? []) {
            const style = getComputedStyle(segment);
            const radii = [
                style.borderTopLeftRadius,
                style.borderTopRightRadius,
                style.borderBottomRightRadius,
                style.borderBottomLeftRadius,
            ];
            const [topLeft, topRight, bottomRight, bottomLeft] = radii.map((radius) => Number.parseFloat(radius)) as [
                number,
                number,
                number,
                number,
            ];
            expect(Math.min(topLeft, topRight, bottomRight, bottomLeft)).toBeGreaterThanOrEqual(8);
            // CSS shrinks every corner of a box whose radii on one side add up to more than that side.
            expect(Math.max(topLeft + bottomLeft, topRight + bottomRight)).toBeLessThanOrEqual(segment.offsetHeight);
            expect(Math.max(topLeft + topRight, bottomLeft + bottomRight)).toBeLessThanOrEqual(segment.offsetWidth);
        }
    });

    it('badPath_aLongLabelWrapsInsideATallerButton', async () => {
        const button = await fixture(html`<hcm-button style="inline-size: 180px">Conectează-te cu Google ca să contribui</hcm-button>`);
        const inner = shadowPart(button, 'button');
        expect(inner.offsetHeight).toBe(52);
        expect(shadowPart(await fixture(html`<hcm-button>Go</hcm-button>`), 'button').offsetHeight).toBe(40);
    });
});

describe('disabled and hovered controls', () => {
    afterEach(() => {
        cleanup();
        document.adoptedStyleSheets = [];
    });

    it('badPath_aCheckedDisabledBoxAndRadioAreDimmed', async () => {
        const box = await input(html`<input type="checkbox" checked disabled />`);
        const dimmed = colourOf(box.parentElement as Element, DIMMED);
        expect(getComputedStyle(box).backgroundColor).toBe(dimmed);
        expect(getComputedStyle(box).borderTopColor).toBe(CLEAR);
        const radio = await input(html`<input type="radio" checked disabled />`);
        expect(getComputedStyle(radio, '::before').backgroundColor).toBe(dimmed);
    });

    it.each(['checkbox', 'radio'])('happyPath_a_%s_showsItsStateLayerUnderThePointer', async (type) => {
        const control = await input(html`<input type=${type} aria-label="Choice" style="margin: 40px" />`);
        expect(getComputedStyle(control, '::after').backgroundImage).toBe('none');
        await userEvent.hover(control);
        expect(getComputedStyle(control, '::after').backgroundImage).toContain('radial-gradient');
        control.disabled = true;
        expect(getComputedStyle(control, '::after').backgroundImage).toBe('none');
    });

    it('happyPath_theSwitchShowsItsStateLayerAroundTheHandle', async () => {
        const element = await fixture(html`<hcm-switch label="Photos" style="margin: 40px"></hcm-switch>`);
        const layer = (): string => getComputedStyle(shadowPart(element, '.handle'), '::before').opacity;
        expect(layer()).toBe('0');
        await userEvent.hover(shadowPart(element, 'button'));
        await expect.poll(layer).toBe('0.08');
    });

    it.each(['filled', 'tonal'] as const)('badPath_aDisabled_%s_iconButtonKeepsAnOpaqueContainer', async (variant) => {
        const off = await fixture(html`<hcm-icon-button variant=${variant} disabled icon="add" label="Zoom in"></hcm-icon-button>`);
        const soft = await fixture(html`<hcm-icon-button variant=${variant} soft-disabled icon="add" label="Zoom in"></hcm-icon-button>`);
        const container = colourOf(
            off.parentElement as Element,
            'color-mix(in srgb, var(--md-sys-color-on-surface) 12%, var(--md-sys-color-surface-container))',
        );
        expect(container).not.toContain('/');
        expect(getComputedStyle(shadowPart(off, 'button')).backgroundColor).toBe(container);
        expect(getComputedStyle(shadowPart(soft, 'button')).backgroundColor).toBe(container);
    });

    it.each(['standard', 'outlined'] as const)('badPath_aDisabled_%s_iconButtonStaysTransparent', async (variant) => {
        const off = await fixture(html`<hcm-icon-button variant=${variant} disabled icon="add" label="Zoom in"></hcm-icon-button>`);
        expect(getComputedStyle(shadowPart(off, 'button')).backgroundColor).toBe(CLEAR);
    });

    it('badPath_aDisabledChipLosesItsSelectedColours', async () => {
        const selected = shadowPart(await fixture(html`<hcm-chip label="1945" selected disabled></hcm-chip>`), 'button');
        const plain = shadowPart(await fixture(html`<hcm-chip label="1945" disabled></hcm-chip>`), 'button');
        const container = colourOf(selected, 'color-mix(in srgb, var(--md-sys-color-on-surface) 12%, transparent)');
        expect(getComputedStyle(selected).backgroundColor).toBe(container);
        expect(getComputedStyle(plain).borderTopColor).toBe(container);
        expect(getComputedStyle(plain).backgroundColor).toBe(CLEAR);
    });

    it('happyPath_theListFilterHasTheFieldsLabelAndRing', async () => {
        const filter = await fixture<HTMLElement>(html`<hcm-list-filter label="Filter the list"></hcm-list-filter>`);
        const label = getComputedStyle(shadowPart(filter, 'label'));
        expect([label.fontSize, label.lineHeight]).toEqual(['14px', '20px']);
        const box = shadowPart(filter, 'input');
        box.focus();
        expect(getComputedStyle(box).outlineWidth).toBe('3px');
        expect(getComputedStyle(box).outlineColor).toBe(colourOf(filter.parentElement as Element, 'var(--md-sys-color-secondary)'));
    });
});

describe('what opens with a motion', () => {
    afterEach(cleanup);

    it('happyPath_aDialogRisesInAndFadesOutOfThePointersWay', async () => {
        const dialog = await fixture<HcmDialog>(html`<hcm-dialog headline="About" close-label="Close">Text</hcm-dialog>`);
        const inner = shadowPart(dialog, 'dialog');
        dialog.open = true;
        await dialog.updateComplete;
        expect(Number(getComputedStyle(inner).opacity)).toBeLessThan(1);
        expect(getComputedStyle(inner).transform).not.toBe('none');
        await Promise.all(inner.getAnimations().map((animation) => animation.finished));
        expect(getComputedStyle(inner).opacity).toBe('1');

        dialog.close();
        await dialog.updateComplete;
        expect(getComputedStyle(inner).pointerEvents).toBe('none');
        await expect.poll(() => getComputedStyle(inner).display).toBe('none');
    });

    it('happyPath_aMenuSlidesInAndGoesAway', async () => {
        const box = await fixture<HTMLElement>(
            html`<div>
                <button>More</button><hcm-menu popover="auto" role="menu"><button role="menuitem">Delete</button></hcm-menu>
            </div>`,
        );
        const menu = typed(part(box, 'hcm-menu'), HcmMenu);
        menu.showPopover();
        expect(Number(getComputedStyle(menu).opacity)).toBeLessThan(1);
        await Promise.all(menu.getAnimations().map((animation) => animation.finished));
        expect(getComputedStyle(menu).opacity).toBe('1');
        const row = part(menu, 'button');
        row.blur();
        await userEvent.hover(row);
        expect(getComputedStyle(row).backgroundColor).not.toBe(CLEAR);
        menu.hidePopover();
        await expect.poll(() => getComputedStyle(menu).display).toBe('none');
    });

    it('happyPath_theFabMenusItemsFanOutNearestFirst', async () => {
        const items = ['a', 'b', 'c', 'd', 'e'].map((value) => ({ value, label: value, icon: 'map' }));
        const menu = await fixture(html`<hcm-fab-menu .items=${items} label="Menu" close-label="Close"></hcm-fab-menu>`);
        shadowPart(menu, '.fab').click();
        await expect.element(page.getByRole('menu')).toBeInTheDocument();
        const rows = [...(menu.shadowRoot?.querySelectorAll('.item') ?? [])];
        expect(rows.map((row) => getComputedStyle(row).transitionDelay.split(', ')[0])).toEqual(['0.09s', '0.09s', '0.06s', '0.03s', '0s']);
        await expect.poll(() => rows.every((row) => getComputedStyle(row).opacity === '1')).toBe(true);
    });

    it('happyPath_aSnackbarRisesIn', async () => {
        const snackbar = await fixture(html`<hcm-snackbar message="Saved" close-label="Close" timeout-ms="0"></hcm-snackbar>`);
        await expect.poll(() => getComputedStyle(shadowPart(snackbar, '.snackbar')).opacity).toBe('1');
    });
});

describe('right to left', () => {
    afterEach(cleanup);

    it.each([
        ['hcm-sheet', html`<hcm-sheet dir="rtl" open label="الصورة" close-label="إغلاق"></hcm-sheet>`, '8px'],
        ['hcm-dialog', html`<hcm-dialog dir="rtl" open headline="اللغة" close-label="إغلاق"></hcm-dialog>`, '12px'],
    ] as const)('happyPath_theHeaderOf_%s_mirrors', async (_name, template, end) => {
        const style = getComputedStyle(shadowPart(await fixture(template), '.header'));
        expect([style.paddingRight, style.paddingLeft]).toEqual(['24px', end]);
    });
});
