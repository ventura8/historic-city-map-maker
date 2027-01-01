import { css } from 'lit';

/**
 * A select that looks like an M3 outlined menu field and stays the browser's own control: its keyboard, its type-ahead and a
 * phone's own picker. Where the browser lets a page style the list (`appearance: base-select`), the list is an M3 Expressive
 * menu as well: large corners, 48 px rows, the chosen one in the secondary container. Elsewhere the system's list opens.
 */
export const selectStyles = css`
    select {
        box-sizing: border-box;
        min-block-size: 56px;
        min-inline-size: 12rem;
        max-inline-size: 100%;
        padding-inline: 16px;
        border: 1px solid var(--md-sys-color-outline);
        border-radius: var(--md-sys-shape-corner-medium);
        background: transparent;
        color: var(--md-sys-color-on-surface);
        font-family: inherit;
        font-size: var(--md-sys-typescale-body-large-size);
        line-height: var(--md-sys-typescale-body-large-line-height);
        cursor: pointer;
    }

    select:disabled {
        border-color: color-mix(in srgb, var(--md-sys-color-on-surface) 12%, transparent);
        color: color-mix(in srgb, var(--md-sys-color-on-surface) 38%, transparent);
        cursor: default;
    }

    option {
        background: var(--md-sys-color-surface-container);
        color: var(--md-sys-color-on-surface);
    }

    @supports (appearance: base-select) {
        select,
        select::picker(select) {
            appearance: base-select;
        }

        select {
            display: inline-flex;
            align-items: center;
            justify-content: space-between;
        }

        select::picker-icon {
            color: var(--md-sys-color-on-surface-variant);
        }

        select::picker(select) {
            box-sizing: border-box;
            max-block-size: min(400px, 60vh);
            margin-block: 4px;
            padding: 4px;
            border: 0;
            border-radius: var(--md-sys-shape-corner-large);
            background: var(--md-sys-color-surface-container);
            color: var(--md-sys-color-on-surface);
            box-shadow: var(--md-sys-elevation-level2);
            scrollbar-width: thin;
            scrollbar-color: var(--md-sys-color-outline-variant) transparent;
        }

        option {
            display: flex;
            gap: 12px;
            align-items: center;
            box-sizing: border-box;
            min-block-size: 48px;
            padding-inline: 12px;
            border-radius: var(--md-sys-shape-corner-medium);
            background: transparent;
        }

        option:hover,
        option:focus-visible {
            background: color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent);
        }

        option:checked {
            background: var(--md-sys-color-secondary-container);
            color: var(--md-sys-color-on-secondary-container);
        }
    }
`;
