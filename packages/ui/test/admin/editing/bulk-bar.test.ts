import { render } from 'lit';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { bulkBar, bulkBarStyles, type BulkBarInput } from '../../../src/admin/editing/bulk-bar.js';
import { defineEditingElements } from '../../../src/admin/editing/define.js';
import type { HcmOverflowMenu } from '../../../src/admin/editing/hcm-overflow-menu.js';
import { cleanup, part } from '../../helpers.js';

interface Harness {
    readonly root: HTMLElement;
    readonly onSelectAll: ReturnType<typeof vi.fn<() => void>>;
    readonly onClear: ReturnType<typeof vi.fn<() => void>>;
    readonly onAction: ReturnType<typeof vi.fn<(id: string) => void>>;
}

function renderBar(overrides: Partial<BulkBarInput> = {}): Harness {
    const onSelectAll = vi.fn<() => void>();
    const onClear = vi.fn<() => void>();
    const onAction = vi.fn<(id: string) => void>();
    const input: BulkBarInput = {
        label: 'Selection actions',
        count: 'Selected: 2',
        selectAll: 'Select all',
        clear: 'Clear selection',
        buttons: [
            { id: 'publish', label: 'Publish', icon: 'publish' },
            { id: 'archive', label: 'Archive', icon: 'archive' },
        ],
        more: [
            { id: 'export', label: 'Export', icon: 'download' },
            { id: 'delete', label: 'Delete', icon: 'delete', disabled: true },
        ],
        moreLabel: 'More actions',
        closeLabel: 'Close',
        off: false,
        onSelectAll,
        onClear,
        onAction,
        ...overrides,
    };
    const root = document.createElement('div');
    document.body.append(root);
    render(bulkBar(input), root);
    return { root, onSelectAll, onClear, onAction };
}

describe('bulkBar', () => {
    beforeAll(() => {
        defineEditingElements();
    });
    afterEach(() => {
        cleanup();
    });

    it('happyPath_rendersControlsAndWiresSelectionAndActionCallbacks', () => {
        const { root, onSelectAll, onClear, onAction } = renderBar();
        const section = part(root, 'section.bulk-bar');
        const publish = part(root, 'hcm-button.publish');
        const archive = part(root, 'hcm-button.archive');
        const more = part(root, 'hcm-overflow-menu.bulk-more') as HcmOverflowMenu;

        expect(section.getAttribute('aria-label')).toBe('Selection actions');
        expect(part(root, '.count').textContent.trim()).toBe('Selected: 2');
        expect(publish.getAttribute('variant')).toBe('filled');
        expect(archive.getAttribute('variant')).toBe('tonal');
        expect(publish.hasAttribute('disabled')).toBe(false);
        expect(more.actions).toEqual([
            { id: 'export', label: 'Export', icon: 'download', disabled: false },
            { id: 'delete', label: 'Delete', icon: 'delete', disabled: true },
        ]);

        part(root, 'hcm-icon-button.clear').click();
        part(root, 'hcm-button.select-all').click();
        publish.click();
        archive.click();
        more.dispatchEvent(new CustomEvent('hcm-action', { detail: { id: 'export' } }));

        expect(onClear).toHaveBeenCalledTimes(1);
        expect(onSelectAll).toHaveBeenCalledTimes(1);
        expect(onAction.mock.calls).toEqual([['publish'], ['archive'], ['export']]);
        expect(bulkBarStyles.cssText).toContain('.bulk-bar');
    });

    it('badPath_disablesActionButtonsAndOverflowItemsWhenOffIsTrue', () => {
        const { root } = renderBar({ off: true });
        const publish = part(root, 'hcm-button.publish');
        const archive = part(root, 'hcm-button.archive');
        const more = part(root, 'hcm-overflow-menu.bulk-more') as HcmOverflowMenu;

        expect(publish.hasAttribute('disabled')).toBe(true);
        expect(archive.hasAttribute('disabled')).toBe(true);
        expect(more.actions.map((action) => action.disabled)).toEqual([true, true]);
    });
});
