import { css } from 'lit';

import { buttonStyles } from '../components/button-styles.js';
import { selectStyles } from '../components/select-styles.js';
import { baseStyles, focusRing } from '../components/styles.js';

/**
 * The start page's own styles: logical properties only, colours, type and shapes from the kit's M3 tokens (its baseline theme,
 * both schemes, contrast checked by the tour), the kit's button, menu field and 56 px fields on native elements, 48 px
 * targets, one column up to a readable width.
 */
export const startHostStyles = css`
    :host {
        display: block;
        min-block-size: 100dvh;
        background: var(--md-sys-color-surface);
        color: var(--md-sys-color-on-surface);
        font-size: var(--md-sys-typescale-body-large-size);
        line-height: var(--md-sys-typescale-body-large-line-height);
    }
`;

export const startStyles = [
    baseStyles,
    focusRing,
    selectStyles,
    buttonStyles,
    css`
        header {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            padding-inline: 16px;
            padding-block: 8px;
            border-block-end: 1px solid var(--md-sys-color-outline-variant);
        }

        .brand {
            margin: 0;
            font-size: var(--md-sys-typescale-title-medium-size);
            font-weight: var(--md-sys-typescale-emphasized-title-medium-weight);
            line-height: var(--md-sys-typescale-title-medium-line-height);
        }

        .language {
            display: flex;
            align-items: center;
            gap: 8px;
        }

        main {
            box-sizing: border-box;
            max-inline-size: 44rem;
            margin-inline: auto;
            padding-inline: 16px;
            padding-block: 16px 48px;
        }

        h1 {
            font-size: var(--md-sys-typescale-headline-large-size);
            font-weight: var(--md-sys-typescale-emphasized-headline-large-weight);
            line-height: var(--md-sys-typescale-headline-large-line-height);
            margin-block: 16px;
        }

        h2 {
            font-size: var(--md-sys-typescale-title-large-size);
            font-weight: var(--md-sys-typescale-emphasized-title-large-weight);
            line-height: var(--md-sys-typescale-title-large-line-height);
            margin-block: 24px 8px;
        }

        .lede {
            color: var(--md-sys-color-on-surface-variant);
        }

        .note {
            color: var(--md-sys-color-on-surface-variant);
            font-size: var(--md-sys-typescale-body-medium-size);
            line-height: var(--md-sys-typescale-body-medium-line-height);
            margin-block: 4px;
        }

        .for-readers {
            position: absolute;
            inline-size: 1px;
            block-size: 1px;
            margin: 0;
            overflow: hidden;
            clip-path: inset(50%);
            white-space: nowrap;
        }

        .alert {
            color: var(--md-sys-color-error);
            margin-block: 4px;
        }

        a:not(.button) {
            color: var(--md-sys-color-primary);
            display: inline-flex;
            align-items: center;
            min-block-size: 48px;
        }

        .panel {
            margin-block: 24px;
            padding: 16px;
            border-radius: var(--md-sys-shape-corner-large);
            background: var(--md-sys-color-surface-container);
        }

        .panel h2 {
            margin-block-start: 0;
        }

        form {
            display: grid;
            gap: 16px;
            justify-items: start;
        }

        fieldset {
            box-sizing: border-box;
            inline-size: 100%;
            margin: 0;
            padding: 16px;
            border: 1px solid var(--md-sys-color-outline-variant);
            border-radius: var(--md-sys-shape-corner-large);
        }

        legend {
            font-size: var(--md-sys-typescale-title-medium-size);
            font-weight: var(--md-sys-typescale-emphasized-title-medium-weight);
            padding-inline: 4px;
        }

        .field {
            display: grid;
            gap: 4px;
            inline-size: 100%;
        }

        .field label {
            font-size: var(--md-sys-typescale-body-medium-size);
            line-height: var(--md-sys-typescale-body-medium-line-height);
        }

        .field input {
            box-sizing: border-box;
            inline-size: 100%;
            min-block-size: 56px;
            padding-inline: 16px;
            border: 1px solid var(--md-sys-color-outline);
            border-radius: var(--md-sys-shape-corner-medium);
            background: transparent;
            color: inherit;
            font: inherit;
        }

        .field input:focus-visible,
        select:focus-visible {
            outline-offset: 0;
        }

        .field input[aria-invalid='true'] {
            border-color: var(--md-sys-color-error);
        }

        .field select {
            inline-size: 100%;
        }

        .edges {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr));
            gap: 8px;
        }

        .choice {
            display: flex;
            align-items: center;
            gap: 12px;
            min-block-size: 48px;
        }

        /* M3 Expressive's segmented list, as the kit's lists: 2 px apart, large corners outside, the step under way the chosen row. */
        .steps {
            list-style: none;
            padding: 0;
            margin-block: 16px;
            display: grid;
            gap: 2px;
        }

        .steps li {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            justify-content: space-between;
            gap: 4px 16px;
            box-sizing: border-box;
            min-block-size: 56px;
            padding: 8px 16px;
            border-radius: var(--md-sys-shape-corner-extra-small);
            background: var(--md-sys-color-surface-container);
        }

        .steps li:first-child {
            border-start-start-radius: var(--md-sys-shape-corner-large);
            border-start-end-radius: var(--md-sys-shape-corner-large);
        }

        .steps li:last-child {
            border-end-start-radius: var(--md-sys-shape-corner-large);
            border-end-end-radius: var(--md-sys-shape-corner-large);
        }

        .steps li[data-state='working'] {
            border-radius: var(--md-sys-shape-corner-large);
            background: var(--md-sys-color-secondary-container);
            color: var(--md-sys-color-on-secondary-container);
        }

        .chip {
            font-size: var(--md-sys-typescale-label-large-size);
            font-weight: var(--md-sys-typescale-emphasized-label-large-weight);
        }

        .steps li[data-state='failed'] .chip {
            color: var(--md-sys-color-error);
        }
    `,
];
