import type { Locale } from '@hcm/shared';
import { expect, type Page, type Route } from '@playwright/test';

import { t, viewer } from '../support/viewer.js';

/** The full-size view (V08) while its image is on its way, and with it: visited by the journey `photo` of e2e/tour/states.ts. */

export interface LightboxTour {
    readonly page: Page;
    readonly lang: Locale;
}

const FULL_IMAGE = '**/web.webp';

/** The full-size images each page holds back in `lightbox-loading`, let go in `lightbox`. */
const HELD = new WeakMap<Page, Route[]>();

async function open({ page, lang }: LightboxTour): Promise<void> {
    await page.getByRole('button', { name: t(lang, 'photo.openLightbox') }).click();
    await expect(page.getByRole('dialog', { name: t(lang, 'lightbox.label') })).toBeVisible();
}

/** The loading indicator over the stage: shown while the image is held back, gone once it has loaded. */
async function expectLoading(page: Page, count: 0 | 1): Promise<void> {
    await expect(viewer(page).locator('hcm-lightbox').getByRole('progressbar')).toHaveCount(count);
}

const escape = ({ lang }: LightboxTour): { readonly opener: string } => ({ opener: t(lang, 'photo.openLightbox') });

export const LIGHTBOX_STATES = {
    'lightbox-loading': {
        title: 'The lightbox while the full image loads: the loading indicator on its scrim',
        enter: async (tour: LightboxTour) => {
            const held: Route[] = [];
            HELD.set(tour.page, held);
            await tour.page.route(FULL_IMAGE, (route) => {
                held.push(route);
            });
            await open(tour);
            await expectLoading(tour.page, 1);
        },
        escape,
    },
    lightbox: {
        title: 'The lightbox over everything, the map and its credits included',
        enter: async (tour: LightboxTour) => {
            await tour.page.unroute(FULL_IMAGE);
            await Promise.all((HELD.get(tour.page) ?? []).map((route) => route.fallback()));
            await open(tour);
            await expectLoading(tour.page, 0);
        },
        escape,
    },
} as const;
