import { expect, type Locator, type Page } from '@playwright/test';

export function overflowMenu(page: Page, name: string): Locator {
    return page.getByRole('menu', { name, exact: true });
}

export async function chooseInMenu(page: Page, scope: Locator, menu: string, action: string): Promise<void> {
    await scope.getByRole('button', { name: menu, exact: true }).click();
    const actions = overflowMenu(page, menu);
    await actions.getByRole('menuitem', { name: action, exact: true }).click();
    await expect(actions).toBeHidden();
}
