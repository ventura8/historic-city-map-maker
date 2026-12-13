import type { Locale } from '@hcm/shared';
import { expect, type Page } from '@playwright/test';

import { mapIdle } from '../support/map.js';
import { openLayers, t, viewer } from '../support/viewer.js';

/**
 * The tour's state of the Layers panel's collapsible sections (owner, 2026-11-22): the aerial imagery section collapsed
 * by its header button. The tour's pages start with every section expanded (e2e/support/test.ts → `layerSections`), so
 * the `layers` state shows them open and this one the collapsed header.
 */
export const LAYER_SECTIONS_STATES = {
    'layers-sections-collapsed': {
        title: 'The aerial imagery card is hidden and its header remains available',
        enter: async ({ page, lang }: { readonly page: Page; readonly lang: Locale }): Promise<void> => {
            await openLayers(page, lang);
            const header = viewer(page)
                .locator('hcm-layer-panel')
                .getByRole('button', { name: t(lang, 'layers.group.aerial'), exact: true });
            if ((await header.getAttribute('aria-expanded')) === 'true') {
                await header.click();
            }
            await expect(viewer(page).locator('hcm-layer-panel #section-aerial')).toBeHidden();
            await mapIdle(page);
        },
    },
} as const;
