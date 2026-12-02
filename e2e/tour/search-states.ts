import type { Locale } from '@hcm/shared';
import { expect, type Page } from '@playwright/test';

import { openViewer, t, viewer } from '../support/viewer.js';

export interface SearchTour {
    readonly page: Page;
    readonly lang: Locale;
}

async function searchToday({ page, lang }: SearchTour, failed: boolean): Promise<void> {
    const search = viewer(page).locator('hcm-search');
    await page.route('**/search/searchbox/v1/forward?**', (route) =>
        route.fulfill({
            json: failed
                ? {}
                : { features: [{ id: 'place', properties: { name: 'Strada Lalelelor' }, geometry: { coordinates: [26.1, 44.4] } }] },
        }),
    );
    const input = search.getByRole('combobox');
    await input.fill('');
    await input.fill('strada');
    await expect(search.getByText(t(lang, failed ? 'search.todayFailed' : 'search.today'), { exact: true })).toBeVisible();
}

export const SEARCH_STATES = {
    'search-today': {
        title: 'Present-day streets below historical search results',
        enter: (tour: SearchTour) => searchToday(tour, false),
    },
    'search-today-failed': {
        title: 'Historical results beside the current place lookup failure',
        enter: (tour: SearchTour) => searchToday(tour, true),
    },
};

export const SEARCH_JOURNEY = {
    title: 'Current places and a failed lookup in viewer search',
    id: 'search-today',
    boot: async ({ page, lang }: SearchTour): Promise<void> => {
        await openViewer(page, { lang });
    },
    states: ['search-today', 'search-today-failed'] as const,
};
