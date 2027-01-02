/**
 * Styles of the editors' pages (`docs/research/M2c-interfaces.md` §9.5): the rows of a list (links to their item, the
 * selected one marked), a pane's sections and headings, the notes, alerts and statuses every screen has (§1.4), chips,
 * rows of actions, and native fields (outlined, 56 px, the ring on `:focus-visible, :focus-within` as the USGS card's
 * fix). Rings stay inside the pane: rows and fields leave room for the 3 px ring and its 2 px offset, because a pane
 * scrolls and would cut a ring that reaches past it (`docs/research/layout-a11y-findings.md`).
 */
import { css } from 'lit';

import { checkboxStyles } from '../../components/checkbox-styles.js';
import { selectStyles } from '../../components/select-styles.js';
import { disclosureStyles } from '../../components/disclosure-styles.js';
import { cornerMorph, visuallyHidden } from '../../components/styles.js';
import { adminBase } from '../shell/admin-styles.js';
import { bulkBarStyles } from './bulk-bar.js';

export const editingStyles = [
    adminBase,
    visuallyHidden,
    checkboxStyles,
    selectStyles,
    disclosureStyles,
    css`
        :host {
            display: block;
        }

        .pane {
            display: flex;
            flex-direction: column;
            gap: 16px;
            box-sizing: border-box;
            max-inline-size: 840px;
            margin-inline: auto;
            padding: 16px;
            overflow-wrap: anywhere;
        }

        h2,
        h3 {
            margin: 0;
        }

        h2 {
            font-size: var(--md-sys-typescale-headline-small-size, 1.5rem);
            line-height: var(--md-sys-typescale-headline-small-line-height, 2rem);
            font-weight: var(--md-sys-typescale-emphasized-headline-small-weight, 500);
        }

        h3 {
            font-size: var(--md-sys-typescale-title-medium-size, 1rem);
            line-height: var(--md-sys-typescale-title-medium-line-height, 1.5rem);
            font-weight: var(--md-sys-typescale-emphasized-title-medium-weight, 700);
        }

        h2:focus,
        h3:focus {
            outline: none;
        }

        h2:focus-visible,
        h3:focus-visible {
            outline: var(--md-sys-state-focus-indicator-thickness, 3px) solid var(--md-sys-color-secondary, Highlight);
        }

        p {
            margin: 0;
            font-size: var(--md-sys-typescale-body-large-size, 1rem);
            line-height: var(--md-sys-typescale-body-large-line-height, 1.5rem);
        }

        .note {
            color: var(--md-sys-color-on-surface-variant, CanvasText);
            font-size: var(--md-sys-typescale-body-medium-size, 0.875rem);
            line-height: var(--md-sys-typescale-body-medium-line-height, 1.25rem);
        }

        .alert {
            display: flex;
            align-items: flex-start;
            gap: 8px;
            padding: 12px 16px;
            border-radius: var(--md-sys-shape-corner-large, 16px);
            background: var(--md-sys-color-error-container, Canvas);
            color: var(--md-sys-color-on-error-container, CanvasText);

            --hcm-focus-ring-color: var(--md-sys-color-on-error-container, CanvasText);
        }

        .alert a {
            color: inherit;
        }

        /* The budget guard's banner lies in a list without a padding of its own (Historical imagery, Jobs). */
        .alert[data-state='guard-paused'] {
            margin: 12px 16px 0;
        }

        .alert-body {
            display: flex;
            flex-direction: column;
            gap: 8px;
            min-inline-size: 0;
        }

        .alert-body > p {
            margin: 0;
        }

        /* A text button on the error container (Take theirs in a conflict banner) reads in the banner's own colour: the
           primary tone did not reach 4.5:1 there (the generic checkers on editing.conflict, DECISIONS-for-review.md §42c). */
        .alert hcm-button[variant='text']::part(button) {
            color: var(--md-sys-color-on-error-container, CanvasText);
        }

        /* The count starts where the list's head does. */
        .list-count {
            padding: 12px 16px 0;
        }

        .status:empty,
        .alert-region:empty {
            display: none;
        }

        .actions {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 8px;
        }

        /* Rows of chips 16 px apart: a 32 px chip's 48 px touch target reaches 8 px above and below it, and two wrapped
           rows 8 px apart would cover each other's (the first row's target was 40 px high on a phone). */
        .chips {
            display: flex;
            flex-wrap: wrap;
            gap: 16px 8px;
        }

        .tag {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            min-block-size: 32px;
            box-sizing: border-box;
            padding: 4px 12px;
            border: 1px solid var(--md-sys-color-outline-variant, CanvasText);
            border-radius: var(--md-sys-shape-corner-small, 8px);
            font-size: var(--md-sys-typescale-label-large-size, 0.875rem);

            --hcm-icon-size: 18px;
        }

        .tag[data-tone='error'] {
            border-color: transparent;
            background: var(--md-sys-color-error-container, Canvas);
            color: var(--md-sys-color-on-error-container, CanvasText);
        }

        .tag[data-tone='good'] {
            border-color: transparent;
            background: var(--md-sys-color-secondary-container, Canvas);
            color: var(--md-sys-color-on-secondary-container, CanvasText);
        }

        .tag[data-tone='wait'] {
            border-color: transparent;
            background: var(--md-sys-color-tertiary-container, Canvas);
            color: var(--md-sys-color-on-tertiary-container, CanvasText);
        }

        .rows {
            display: flex;
            flex-direction: column;
            gap: 2px;
            margin: 0;
            padding: 8px 16px;
            list-style: none;
        }

        /*
         * M3 Expressive's segmented list (the public map's rowStyles): rows 2 px apart on their own surface, large corners outside
         * and extra-small ones between; the chosen row is a large-cornered one in the secondary container.
         */
        .rows:not(.log) > li {
            border-radius: var(--md-sys-shape-corner-extra-small, 4px);
            background: var(--md-sys-color-surface-container, Canvas);

            ${cornerMorph}
        }

        .rows:not(.log) > li:first-child {
            border-start-start-radius: var(--md-sys-shape-corner-large, 16px);
            border-start-end-radius: var(--md-sys-shape-corner-large, 16px);
        }

        .rows:not(.log) > li:last-child {
            border-end-start-radius: var(--md-sys-shape-corner-large, 16px);
            border-end-end-radius: var(--md-sys-shape-corner-large, 16px);
        }

        .row {
            display: flex;
            flex-direction: column;
            justify-content: center;
            gap: 2px;
            box-sizing: border-box;
            min-block-size: 56px;
            padding: 8px 16px;
            border-radius: inherit;
            color: inherit;
            text-decoration: none;
        }

        /* Inside the row: the next one, 2 px away, would be drawn over a ring outside it. */
        .row:focus-visible {
            outline-offset: calc(-1 * var(--md-sys-state-focus-indicator-thickness, 3px));
        }

        button.row {
            inline-size: 100%;
            border: none;
            font: inherit;
            text-align: start;
            cursor: pointer;
        }

        /* The state layer of every row that is a link or a button: the row's own text colour over its fill. */
        :is(a, button):is(.row, .photo) {
            background: var(--hcm-row-fill, transparent);
        }

        :is(a, button):is(.row, .photo):hover {
            background: color-mix(
                in srgb,
                currentcolor calc(var(--md-sys-state-hover-state-layer-opacity, 0.08) * 100%),
                var(--hcm-row-fill, transparent)
            );
        }

        :is(a, button):is(.row, .photo):active {
            background: color-mix(
                in srgb,
                currentcolor calc(var(--md-sys-state-pressed-state-layer-opacity, 0.1) * 100%),
                var(--hcm-row-fill, transparent)
            );
        }

        /* The whole chosen row is one shape, its check box, handle and arrows too; a pressed row takes the same corners. */
        .rows:not(.log) > li:has(> [aria-current]:not([aria-current='false'])),
        .rows:not(.log) > li:has(> :is(.row, .photo):active) {
            border-radius: var(--md-sys-shape-corner-large, 16px);
        }

        /* A ticked row is tinted like the chosen one and keeps its corners: the large ones mark the open item among the ticked. */
        .rows:not(.log) > li:has(> [aria-current]:not([aria-current='false'])),
        .rows:not(.log) > li:has(> :is(.select, .check) input:checked) {
            background: var(--md-sys-color-secondary-container, Highlight);
            color: var(--md-sys-color-on-secondary-container, HighlightText);

            --md-sys-color-on-surface-variant: var(--md-sys-color-on-secondary-container, HighlightText);
        }

        /* Its check box takes the row's text colour: primary reaches only 2:1 on the tint in high contrast. */
        .rows:not(.log) > li > :is(.select, .check):has(input:checked),
        .rows:not(.log) > li:has(> [aria-current]:not([aria-current='false'])) > :is(.select, .check) {
            --md-sys-color-primary: var(--md-sys-color-on-secondary-container, HighlightText);
            --md-sys-color-on-primary: var(--md-sys-color-secondary-container, Highlight);
            --md-sys-color-secondary: var(--md-sys-color-on-secondary-container, HighlightText);
        }

        :is(a, button):is(.row, .photo)[aria-current]:not([aria-current='false']) {
            color: var(--md-sys-color-on-secondary-container, HighlightText);

            --hcm-row-fill: var(--md-sys-color-secondary-container, Highlight);
        }

        .row-title {
            font-size: var(--md-sys-typescale-body-large-size, 1rem);
            line-height: var(--md-sys-typescale-body-large-line-height, 1.5rem);
        }

        .row-detail {
            color: var(--md-sys-color-on-surface-variant, CanvasText);
            font-size: var(--md-sys-typescale-body-medium-size, 0.875rem);
            line-height: var(--md-sys-typescale-body-medium-line-height, 1.25rem);
        }

        [aria-current]:not([aria-current='false']) .row-detail {
            color: inherit;
        }

        .list-head {
            display: flex;
            flex-direction: column;
            gap: 12px;
            padding: 16px 16px 0;
        }

        /* Under a pane's own padding the head starts at once. */
        .pane + .list-head {
            padding-block-start: 0;
        }

        .facts {
            display: grid;
            grid-template-columns: minmax(0, max-content) minmax(0, 1fr);
            gap: 8px 16px;
            margin: 0;
        }

        .facts dt {
            color: var(--md-sys-color-on-surface-variant, CanvasText);
        }

        .facts dd {
            margin: 0;
        }

        .field {
            display: flex;
            flex-direction: column;
            gap: 4px;
        }

        /* Two buttons one above the other: their 48 px targets around 40 px buttons need 8 px between them, or the later one's
           covers the earlier one's foot (the shot direction's Set from view over Clear at 360 px, lesson 816). */
        .field > hcm-button + hcm-button {
            margin-block-start: 4px;
        }

        .field label {
            font-size: var(--md-sys-typescale-body-medium-size, 0.875rem);
        }

        .field input:where(:not([type='checkbox'], [type='radio'])),
        .field select,
        .field textarea {
            box-sizing: border-box;
            min-block-size: 56px;
            min-inline-size: 0;
            padding-inline: 16px;
            border: 1px solid var(--md-sys-color-outline, CanvasText);
            border-radius: var(--md-sys-shape-corner-medium, 12px);
            background: transparent;
            color: inherit;
            font: inherit;
        }

        .field textarea {
            min-block-size: 96px;
            padding-block: 12px;
            resize: vertical;
        }

        .field input:focus-visible,
        .field input:focus-within,
        .field select:focus-visible,
        .field textarea:focus-visible {
            outline: var(--md-sys-state-focus-indicator-thickness, 3px) solid var(--md-sys-color-secondary, Highlight);
            outline-offset: 0;
        }

        .field[data-invalid] input {
            border-color: var(--md-sys-color-error, CanvasText);
        }

        .field .error {
            color: var(--md-sys-color-error, CanvasText);
            font-size: var(--md-sys-typescale-body-small-size, 0.75rem);
        }

        /* A check box or radio with its words: one 48 px row, so its target never meets the line above. */
        .choice {
            display: flex;
            align-items: center;
            gap: 12px;
            min-block-size: 48px;
        }

        a.external {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            min-block-size: 48px;

            --hcm-icon-size: 18px;
        }

        pre.text {
            margin: 0;
            padding: 16px;
            border-radius: var(--md-sys-shape-corner-large, 16px);
            background: var(--md-sys-color-surface-container, Canvas);
            font-family: ui-monospace, monospace;
            font-size: var(--md-sys-typescale-body-small-size, 0.75rem);
            white-space: pre-wrap;
            overflow-wrap: anywhere;
        }
    `,
    bulkBarStyles,
];
