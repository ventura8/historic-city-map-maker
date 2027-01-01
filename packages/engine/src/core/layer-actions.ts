/** Layer, timeline and filter actions shared by the viewer's store and its UI port. */
import { findOverlay, PHOTOS_NEAR_WINDOWS, withOverlayVisibility, withVisibleOpaque } from '@hcm/shared';
import type { MapLabels } from '@hcm/shared/map-labels';

import type { ViewerDeps } from './deps.js';
import { withRequestedLabels } from './map-labels.js';
import { setOverlayGroup, setOverlayOpacityOf } from './overlay-groups.js';
import { placeLayer, togglePlan } from './place-plan.js';
import { withFrontLayer, withLayerDefaults, withLayerYear, withYear, type ViewerState } from './state.js';
import type { HashWriter } from './url-sync.js';
import type { ViewerStore } from './viewer-actions.js';

export abstract class LayerActions {
    abstract readonly deps: ViewerDeps;
    abstract readonly hash: HashWriter;
    abstract getState(): ViewerState;
    abstract set(next: ViewerState): void;

    readonly setYear = (year: number | null): boolean => this.#moveTimeline(withYear(this.getState(), year));
    readonly pickLayer = (layerId: string): boolean => this.#moveTimeline(withFrontLayer(this.getState(), layerId));

    /** The timeline's stop or front changed: the state, `year_change` when the year did, then the hash; false: no change. */
    #moveTimeline(next: ViewerState): boolean {
        if (next === this.getState()) {
            return false;
        }
        const changed = next.year !== this.getState().year;
        this.set(next);
        if (changed) {
            this.deps.telemetry.logEvent({ name: 'year_change', year: next.year });
        }
        this.hash.schedule();
        return true;
    }

    toggleOverlay(overlayId: string, visible?: boolean): void {
        const state = this.getState();
        const plan = placeLayer(state, overlayId);
        if (plan !== undefined) {
            this.setHashed(togglePlan(state, plan, visible));
            return;
        }
        const overlays = withVisibleOpaque(withOverlayVisibility(state.overlays, overlayId, visible));
        const overlay = findOverlay(overlays, overlayId);
        if (overlays === state.overlays || overlay === undefined) {
            return;
        }
        const year = state.year;
        this.set(withLayerYear({ ...state, overlays }, overlay));
        this.deps.telemetry.logEvent({ name: 'layer_toggle', layerId: overlayId, visible: overlay.visible });
        if (this.getState().year !== year) {
            this.deps.telemetry.logEvent({ name: 'year_change', year: this.getState().year });
        }
        this.hash.schedule();
    }

    readonly toggleOverlayGroup: ViewerStore['toggleOverlayGroup'] = (id, group, visible) => {
        setOverlayGroup(this, id, group, visible);
    };

    readonly setOverlayOpacity: ViewerStore['setOverlayOpacity'] = (id, opacity, final = false) => {
        setOverlayOpacityOf(this, id, opacity, final);
    };

    setMapLabels(labels: Partial<MapLabels>): void {
        const state = this.getState();
        const mapLabels = withRequestedLabels(state.mapLabels, labels);
        this.setHashed(mapLabels === state.mapLabels ? state : { ...state, mapLabels });
    }

    setFeaturedSites(visible: boolean): void {
        const state = this.getState();
        this.setHashed(visible === state.featuredSites ? state : { ...state, featuredSites: visible });
    }

    setTodayStreets(visible: boolean): void {
        this.setHashed({ ...this.getState(), todayStreets: visible });
    }

    setPhotosNear(window: number | null): void {
        const state = this.getState();
        const offered = window === null || PHOTOS_NEAR_WINDOWS.some((each) => each === window);
        this.setHashed(offered && window !== state.photosNear ? { ...state, photosNear: window } : state);
    }

    resetLayers(): void {
        const state = this.getState();
        const { manifest } = state;
        if (manifest !== null) {
            this.#moveTimeline(withLayerDefaults(state, manifest));
        }
    }

    /** `next`, and its hash written once the view settles; nothing when it is the current state. */
    protected setHashed(next: ViewerState): void {
        if (next !== this.getState()) {
            this.set(next);
            this.hash.schedule();
        }
    }
}
