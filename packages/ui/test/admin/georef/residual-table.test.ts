import type { Gcp } from '@hcm/shared';
import { render } from 'lit';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { residualTable, type ResidualTable } from '../../../src/admin/georef/residual-table.js';

const PAIRS: readonly Gcp[] = [
    { id: 'g1', pixel: { x: 100.25, y: 200.75 }, geo: { lat: 44.435123, lng: 26.102345 }, enabled: true, origin: 'manual' },
    { id: 'g2', pixel: { x: 300.5, y: 400.5 }, geo: { lat: 44.445123, lng: 26.112345 }, enabled: false, origin: 'manual' },
    { id: 'g3', pixel: { x: 500, y: 600 }, geo: { lat: 44.455123, lng: 26.122345 }, enabled: true, origin: 'manual' },
];

let host: HTMLDivElement | null = null;

function mount(overrides: Partial<ResidualTable> = {}): {
    container: HTMLDivElement;
    onSort: ReturnType<typeof vi.fn>;
    onSelect: ReturnType<typeof vi.fn>;
    onToggle: ReturnType<typeof vi.fn>;
    onRemove: ReturnType<typeof vi.fn>;
} {
    const onSort = vi.fn();
    const onSelect = vi.fn();
    const onToggle = vi.fn();
    const onRemove = vi.fn();
    const props: ResidualTable = {
        locale: 'en',
        pairs: PAIRS,
        residuals: { g1: 2.4, g3: 12.8 },
        selected: 'g1',
        sort: 'pair',
        readOnly: false,
        onSort,
        onSelect,
        onToggle,
        onRemove,
        ...overrides,
    };
    host = document.createElement('div');
    document.body.append(host);
    render(residualTable(props), host);
    return { container: host, onSort, onSelect, onToggle, onRemove };
}

function must<T extends Element>(root: ParentNode, selector: string): T {
    const found = root.querySelector<T>(selector);
    if (found === null) {
        throw new Error(`Expected element matching ${selector}`);
    }
    return found;
}

function at<T>(items: readonly T[], index: number): T {
    const item = items[index];
    if (item === undefined) {
        throw new Error(`Expected item at index ${String(index)}`);
    }
    return item;
}

describe('residualTable', () => {
    afterEach(() => {
        host?.remove();
        host = null;
    });

    it('happyPath_rendersRowsSortedByPairAndWiresCallbacks', () => {
        const { container, onSort, onSelect, onToggle, onRemove } = mount();

        const rows = Array.from(container.querySelectorAll<HTMLTableRowElement>('tbody tr'));
        expect(rows.map((tr) => tr.getAttribute('data-pair'))).toEqual(['g1', 'g2', 'g3']);
        expect(at(rows, 0).hasAttribute('data-selected')).toBe(true);
        expect(at(rows, 1).hasAttribute('data-selected')).toBe(false);

        const residualCells = rows.map((tr) => must<HTMLTableCellElement>(tr, 'td[data-residual]').textContent?.trim());
        expect(residualCells).toEqual(['2.4 m', '–', '12.8 m']);

        const sortButtons = Array.from(container.querySelectorAll<HTMLButtonElement>('thead th button.sort'));
        expect(at(sortButtons, 0).closest('th')?.getAttribute('aria-sort')).toBe('ascending');
        expect(at(sortButtons, 1).closest('th')?.getAttribute('aria-sort')).toBe('none');
        at(sortButtons, 1).click();
        expect(onSort).toHaveBeenCalledWith('residual');

        const selectedButton = must<HTMLButtonElement>(at(rows, 0), 'button.pair');
        expect(selectedButton.getAttribute('aria-pressed')).toBe('true');
        selectedButton.click();
        expect(onSelect).toHaveBeenCalledWith(null);

        const unselectedButton = must<HTMLButtonElement>(at(rows, 1), 'button.pair');
        expect(unselectedButton.getAttribute('aria-pressed')).toBe('false');
        unselectedButton.click();
        expect(onSelect).toHaveBeenCalledWith('g2');

        const checkbox = must<HTMLInputElement>(at(rows, 1), 'input[type="checkbox"]');
        expect(checkbox.checked).toBe(false);
        expect(checkbox.disabled).toBe(false);
        checkbox.click();
        expect(onToggle).toHaveBeenCalledWith('g2');

        const removeButton = must<HTMLElement>(at(rows, 2), 'hcm-icon-button');
        expect(removeButton.hasAttribute('disabled')).toBe(false);
        removeButton.click();
        expect(onRemove).toHaveBeenCalledWith('g3');

        expect(container.querySelectorAll('p.note').length).toBe(1);
    });

    it('happyPath_sortsByResidualDescendingWithMissingResidualsLast', () => {
        const { container, onSort } = mount({ sort: 'residual', selected: null });

        const rows = Array.from(container.querySelectorAll<HTMLTableRowElement>('tbody tr'));
        expect(rows.map((tr) => tr.getAttribute('data-pair'))).toEqual(['g3', 'g1', 'g2']);

        const sortButtons = Array.from(container.querySelectorAll<HTMLButtonElement>('thead th button.sort'));
        expect(at(sortButtons, 0).closest('th')?.getAttribute('aria-sort')).toBe('none');
        expect(at(sortButtons, 1).closest('th')?.getAttribute('aria-sort')).toBe('descending');
        at(sortButtons, 0).click();
        expect(onSort).toHaveBeenCalledWith('pair');
    });

    it('happyPath_readOnlyDisablesInputsAndHidesTableHint', () => {
        const { container } = mount({ readOnly: true });

        const checkbox = must<HTMLInputElement>(container, 'tbody input[type="checkbox"]');
        expect(checkbox.disabled).toBe(true);
        const removeButton = must<HTMLElement>(container, 'tbody hcm-icon-button');
        expect(removeButton.hasAttribute('disabled')).toBe(true);
        expect(container.querySelector('p.note')).toBeNull();
    });

    it('badPath_rendersEmptyStateWhenNoPairsExist', () => {
        const { container } = mount({ pairs: [], residuals: {}, selected: null });

        expect(container.querySelector('table')).toBeNull();
        expect(container.querySelector('p[data-state="no-pairs"]')).not.toBeNull();
    });
});
