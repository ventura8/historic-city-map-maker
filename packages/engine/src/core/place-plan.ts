import type { DecodedHash, HashState, Layer } from '@hcm/shared';

import { hasPoi, openPlan, type ViewerState } from './state.js';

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

/**
 * The plan and place of a link: the plan over its place's open card; a plan the manifest does not have, or that is not this
 * place's, still opens the place's card, without a plan (the owner's decision, 2026-12-09).
 */
export function restorePlan(state: ViewerState, hash: DecodedHash): ViewerState {
    const plan = linkedPlan(state, hash);
    if (plan !== undefined) {
        return openPlan({ ...state, selectedPoiId: plan.place }, plan.id, plan.owners);
    }
    const cleared = clearPlan(state);
    const place = placeWithoutPlan(cleared, hash);
    return place === undefined ? cleared : { ...cleared, selectedPoiId: place, selectedPhotoId: null, lightbox: false, sheet: 'poi' };
}

/** The link's plan when it is one of the link's place's plans, with its owners. */
function linkedPlan(
    state: ViewerState,
    { plan, place }: DecodedHash,
): { id: string; place: string; owners: readonly string[] } | undefined {
    if (place === undefined) {
        return undefined;
    }
    const layer = placeLayer(state, plan);
    return layer?.placeIds?.includes(place) === true ? { id: layer.id, place, owners: layer.placeIds } : undefined;
}

/** The link's place when it names a plan that cannot be shown and the place itself exists. */
function placeWithoutPlan(state: ViewerState, { plan, place }: DecodedHash): string | undefined {
    return plan !== undefined && place !== undefined && hasPoi(state, place) ? place : undefined;
}

function clearPlan(state: ViewerState): ViewerState {
    if (state.planId === undefined) {
        return state;
    }
    const sheet = state.sheet === 'poi' ? 'none' : state.sheet;
    return { ...state, planId: undefined, selectedPoiId: null, sheet };
}
