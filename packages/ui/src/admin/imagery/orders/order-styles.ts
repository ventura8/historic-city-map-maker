/**
 * The order card's styles (`docs/research/M4-interfaces.md` §1.7): a card like the approval card, the guide's numbered
 * steps. EarthExplorer's link is the kit's filled button (`components/button-styles.ts`), the flow's first input.
 */
import { css } from 'lit';

import { buttonStyles } from '../../../components/button-styles.js';

export const orderStyles = [
    ...buttonStyles,
    css`
        .order-card {
            display: flex;
            flex-direction: column;
            gap: 12px;
            padding: 16px;
            border-radius: var(--md-sys-shape-corner-large, 16px);
            background: var(--md-sys-color-surface-container-low, Canvas);
        }

        .order-card > h3,
        .order-card > p,
        .order-card .guide {
            margin: 0;
        }

        .order-card .guide {
            display: flex;
            flex-direction: column;
            gap: 4px;
            padding-inline-start: 24px;
        }

        .order-card .guide-label {
            font-weight: var(--md-sys-typescale-title-small-weight, 500);
        }
    `,
];
