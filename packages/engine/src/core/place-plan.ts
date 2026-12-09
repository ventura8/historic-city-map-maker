import type { DecodedHash, HashState, Layer } from '@hcm/shared';

import { openPlan, type ViewerState } from './state.js';

export function placeLayer(state: ViewerState, id: string | undefined): Layer | undefined {
    return state.manifest?.layers.find((layer) => layer.id === id && layer.placeIds?.length);
}

export function togglePlan(state: ViewerState, plan: Layer, visible?: boolean): ViewerState {
    const show = visible ?? state.planId !== plan.id;
    if (show) {
        return openPlan(state, plan.id, plan.placeIds ?? []);
    }
    return state.planId === plan.id ? { ...state, planId: undefined } : state;
}

export function planHash({ planId, selectedPoiId }: ViewerState): Pick<HashState, 'plan' | 'place'> {
    return planId !== undefined && selectedPoiId !== null ? { plan: planId, place: selectedPoiId } : {};
}

export function restorePlan(state: ViewerState, hash: DecodedHash): ViewerState {
    const plan = placeLayer(state, hash.plan);
    if (hash.place !== undefined && plan?.placeIds?.includes(hash.place)) {
        return openPlan({ ...state, selectedPoiId: hash.place }, plan.id, plan.placeIds);
    }
    return clearPlan(state);
}

function clearPlan(state: ViewerState): ViewerState {
    if (state.planId === undefined) {
        return state;
    }
    const sheet = state.sheet === 'poi' ? 'none' : state.sheet;
    return { ...state, planId: undefined, selectedPoiId: null, sheet };
}
