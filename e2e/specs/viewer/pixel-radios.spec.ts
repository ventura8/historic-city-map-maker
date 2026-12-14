import type { Locator, Page } from '@playwright/test';

import { chipColours, isDark } from '../../support/chip-colours.js';
import { isColour, probePixel } from '../../support/site.js';
import { expect, test } from '../../support/test.js';
import { openLayers, openViewer, t } from '../../support/viewer.js';

async function expectRing(radio: Locator, role: string): Promise<void> {
    const expected = await radio.evaluate((input, token) => {
        const probe = document.createElement('span');
        probe.style.color = `var(--md-sys-color-${token})`;
        input.after(probe);
        const colour = getComputedStyle(probe).color;
        probe.remove();
        return colour;
    }, role);
    await expect(radio).toHaveCSS('appearance', 'none');
    await expect(radio).toHaveCSS('border-top-color', expected);
    await expect
        .poll(() => radio.evaluate((input) => getComputedStyle(input, '::before').backgroundColor))
        .toBe(role === 'primary' ? expected : 'rgba(0, 0, 0, 0)');
}

async function expectPaintedDot(page: Page, radio: Locator): Promise<void> {
    await radio.scrollIntoViewIfNeeded();
    const { fillRole } = await chipColours(radio, { fill: 'primary', text: 'on-surface' });
    const centre = await radio.evaluate((input) => {
        const box = input.getBoundingClientRect();
        return { x: Math.floor(box.x + box.width / 2), y: Math.floor(box.y + box.height / 2) };
    });
    const [red, green, blue] = fillRole;
    await expect.poll(async () => isColour(await probePixel(page, centre.x, centre.y), [red, green, blue])).toBe(true);
}

test('Photos radios use the dark palette before and after a tap', { tag: '@S-V04-BAD-PIXEL-RADIOS' }, async ({ page, lang }) => {
    await openViewer(page, { lang });
    await openLayers(page, lang);
    const photos = page.locator('hcm-photos-control:visible');
    await photos.getByRole('button', { name: t(lang, 'photosScope.options') }).tap();
    const surface = await chipColours(photos.locator('.popover'), { fill: 'surface-container-high', text: 'on-surface' });
    expect(isDark(surface.fill)).toBe(true);
    const all = photos.getByRole('radio', { name: t(lang, 'photosScope.all'), exact: true });
    const near = photos.getByRole('radio', { name: t(lang, 'photosScope.near'), exact: true });
    await expectRing(all, 'primary');
    await expectRing(near, 'on-surface-variant');
    await near.tap();
    await expect(near).toBeChecked();
    await expectRing(all, 'on-surface-variant');
    await expectRing(near, 'primary');
    await expectPaintedDot(page, near);
});
