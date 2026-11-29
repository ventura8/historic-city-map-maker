/**
 * The order card's actions' state (`order-actions.ts`): its shape and the idle state, which the Imagery area's state holds from the
 * start, while the actions themselves are a lazy chunk fetched on the first one.
 */
import type { NoticeInput } from '../../state/state.js';

export type OrderAction = 'mark' | 'check' | 'cancel' | 'unusable';

export interface OrderActionsState {
    /** The action running, for which scene. */
    readonly ordering: { readonly id: string; readonly action: OrderAction } | null;
    /** The last refusal, on its scene's card. */
    readonly orderRefusal: { readonly id: string; readonly notice: NoticeInput; readonly action?: 'unusable' } | null;
}

export const IDLE_ORDERS: OrderActionsState = { ordering: null, orderRefusal: null };
