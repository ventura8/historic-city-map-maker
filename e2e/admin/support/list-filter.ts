import { expect, type Locator, type Page } from '@playwright/test';

import { contentText } from './ops.js';

/**
 * The filter box above an admin list (behaviour A235, `<hcm-list-filter>`), driven as a person does on every page that has
 * one: a typed word keeps the matching row and stays in the address; a word no row has says so, and Clear filter brings
 * every row back. The specs give the list; the steps are the same everywhere.
 */
interface FilteredList {
    readonly page: Page;
    readonly lang: 'ro' | 'en';
    /** Every row of the list, whatever the filter. */
    readonly rows: Locator;
    /** How many rows the unfiltered list has. */
    readonly all: number;
    /** What the list waits for before its first row (a function's cold start); Playwright's own when absent. */
    readonly timeout?: number;
}

/** A word no row of any seeded list holds. */
const NO_MATCH = 'nimic';

/** The page's filter box. */
export function filterBox(page: Page, lang: 'ro' | 'en'): Locator {
    return page.getByRole('searchbox', { name: contentText(lang, 'adminContent.common.filterLabel'), exact: true });
}

/** `query`, typed key by key, keeps one row, `kept`, and is in the address (`?q=`). */
export async function expectFilterKeeps(list: FilteredList, query: string, kept: Locator): Promise<void> {
    const { page, lang, rows, all, timeout } = list;
    await expect(rows).toHaveCount(all, timeout === undefined ? {} : { timeout });
    const box = filterBox(page, lang);
    await box.click();
    await page.keyboard.type(query);
    await expect(rows).toHaveCount(1);
    await expect(kept).toBeVisible();
    await expect(box).toHaveValue(query);
    await expect(page).toHaveURL(new RegExp(`#/[^?]+\\?q=${query}$`));
}

/** A word no row has: no row is left and the page says so, naming the word. */
export async function expectFilterNone({ page, lang, rows }: FilteredList): Promise<void> {
    await filterBox(page, lang).fill(NO_MATCH);
    await expect(rows).toHaveCount(0);
    await expect(page.getByText(contentText(lang, 'adminContent.common.filterNone', { query: NO_MATCH }))).toBeVisible();
}

/** Clear filter empties the box and the address, and every row is back. */
export async function expectFilterCleared({ page, lang, rows, all }: FilteredList): Promise<void> {
    await page.getByRole('button', { name: contentText(lang, 'adminContent.common.filterReset'), exact: true }).click();
    await expect(filterBox(page, lang)).toHaveValue('');
    await expect(rows).toHaveCount(all);
    await expect(page).not.toHaveURL(/[?&]q=/);
}

/** The whole round on one list: `query` keeps `kept`, a word nothing matches says so, Clear filter brings every row back. */
export async function expectListFilter(list: FilteredList, query: string, kept: Locator): Promise<void> {
    await expectFilterKeeps(list, query, kept);
    await expectFilterNone(list);
    await expectFilterCleared(list);
}
