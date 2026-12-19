import { html, render } from 'lit';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { type EntryContext, entryDetail, historyStyles } from '../../../src/admin/history/history-detail.js';
import { EMPTY } from '../../../src/admin/shell/empty.js';
import { deepText, defineAll } from '../shell/fake-app.js';
import { historyItem } from './fixtures.js';

function renderDetail(overrides: Partial<EntryContext> = {}): HTMLDivElement {
    const container = document.createElement('div');
    document.body.append(container);
    const context: EntryContext = {
        locale: 'en',
        entry: historyItem(),
        changes: [{ field: 'published', before: true, after: false }],
        heading: 'Changed by Ion on Oct 17, 2026',
        refusal: EMPTY,
        reverting: false,
        ask: vi.fn(),
        ...overrides,
    };
    render(entryDetail(context), container);
    return container;
}

describe('entryDetail', () => {
    beforeAll(defineAll);
    afterEach(() => {
        document.body.replaceChildren();
    });

    it('happyPath_rendersChangesBeforeAndAfterAndInvokesAskOnRevert', () => {
        const ask = vi.fn();
        const container = renderDetail({
            changes: [
                { field: 'published', before: true, after: false },
                { field: 'title', before: { ro: 'Gara veche' }, after: { ro: 'Gara de Nord', en: 'North Station' } },
            ],
            ask,
        });

        expect(historyStyles.cssText).toContain('.changes');
        expect(container.querySelector('[data-detail-heading]')?.textContent).toBe('Changed by Ion on Oct 17, 2026');
        expect(container.querySelectorAll('.change')).toHaveLength(2);
        expect(deepText(container)).toContain('Published Before: yes After: no');

        const button = container.querySelector('.actions hcm-button') as HTMLElement & { disabled: boolean };
        expect(button.getAttribute('icon')).toBe('undo');
        expect(button.disabled).toBe(false);
        expect(button.textContent?.trim()).toBe('Revert');
        button.click();
        expect(ask).toHaveBeenCalledTimes(1);
    });

    it('happyPath_rendersRestoreButtonForDeletedEntryAndDisablesWhileReverting', () => {
        const container = renderDetail({
            entry: historyItem({ action: 'delete' }),
            changes: [],
            reverting: true,
        });

        expect(container.querySelector('.note')?.textContent).toBe('No field changed.');
        const button = container.querySelector('.actions hcm-button') as HTMLElement & { disabled: boolean };
        expect(button.getAttribute('icon')).toBe('restore');
        expect(button.disabled).toBe(true);
        expect(button.textContent?.trim()).toBe('Restore');
    });

    it('badPath_rendersCreationNoteAndRefusalAlertWithoutRevertButton', () => {
        const container = renderDetail({
            entry: historyItem({ action: 'create', changedFields: [], previous: null }),
            changes: [],
            refusal: html`<div role="alert">Nothing to restore</div>`,
        });

        expect(container.querySelector('[role="alert"]')?.textContent).toBe('Nothing to restore');
        expect(container.querySelectorAll('.note')).toHaveLength(2);
        expect(deepText(container)).toContain('The creation has no earlier version to bring back.');
        expect(container.querySelector('.actions')).toBeNull();
    });
});
