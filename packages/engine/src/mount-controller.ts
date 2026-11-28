import { viewerLocaleOf, type ViewerLocale } from '@hcm/shared';
import type { MapLabels } from '@hcm/shared/map-labels';
import type { ViewerController, ViewerReady } from '@hcm/ui';
import type { Unsubscribe } from '@hcm/ui/map';

import type { ViewerState, ViewerStore } from './core/store.js';

function deferred<T>(): { readonly promise: Promise<T>; readonly resolve: (value: T) => void } {
    let resolve: (value: T) => void = () => undefined;
    const promise = new Promise<T>((done) => {
        resolve = done;
    });
    return { promise, resolve };
}

/** How `ready` settles for a state: ok once the map is ready, not ok once boot failed, else still pending (null). */
export function readyOutcome(state: Pick<ViewerState, 'status' | 'manifest' | 'error'>): ViewerReady | null {
    if (state.status === 'ready' && state.manifest !== null) {
        return { ok: true, cityId: state.manifest.city.id };
    }
    return state.status === 'error' && state.error !== null ? { ok: false, code: state.error.code } : null;
}

/**
 * The controller of a booted viewer: calls made before `ready` settles wait and run once the map is ready (they are
 * dropped when boot fails); after `destroy` every call does nothing.
 */
export class Controller implements ViewerController {
    readonly ready: Promise<ViewerReady>;
    readonly #store: ViewerStore;
    readonly #teardown: () => void;
    readonly #resolve: (ready: ViewerReady) => void;
    readonly #queue: (() => void)[] = [];
    readonly #unsubscribe: Unsubscribe;
    #outcome: ViewerReady | null = null;
    #destroyed = false;

    constructor(store: ViewerStore, teardown: () => void) {
        const { promise, resolve } = deferred<ViewerReady>();
        this.ready = promise;
        this.#resolve = resolve;
        this.#store = store;
        this.#teardown = teardown;
        this.#unsubscribe = store.subscribe((state) => {
            this.#settle(readyOutcome(state));
        });
        this.#settle(readyOutcome(store.getState()));
    }

    setYear(year: number | null): void {
        this.#run(() => {
            this.#store.setYear(year);
        });
    }

    toggleLayer(layerId: string, visible?: boolean): void {
        this.#run(() => {
            this.#store.toggleOverlay(layerId, visible);
        });
    }

    setOverlayOpacity(overlayId: string, opacity: number): void {
        this.#run(() => {
            this.#store.setOverlayOpacity(overlayId, opacity, true);
        });
    }

    openPhoto(photoId: string | null): void {
        this.#run(() => {
            this.#store.openPhoto(photoId);
        });
    }

    openPoi(poiId: string | null): void {
        this.#run(() => {
            this.#store.openPoi(poiId);
        });
    }

    /** One of the viewer's languages by its code or a tag of it (`de`, `de-AT`); anything else is ignored. */
    setLang(lang: ViewerLocale): void {
        const locale = viewerLocaleOf(lang);
        this.#run(() => {
            if (locale !== undefined) {
                this.#store.setLocale(locale);
            }
        });
    }

    openCompare(layerId: string | null, options?: { readonly position?: number }): void {
        this.#run(() => {
            this.#store.openCompare(layerId, options?.position);
        });
    }

    setComparePosition(position: number): void {
        this.#run(() => {
            this.#store.setComparePosition(position);
        });
    }

    closeCompare(): void {
        this.#run(() => {
            this.#store.closeCompare();
        });
    }

    setMapLabels(labels: Partial<MapLabels>): void {
        this.#run(() => {
            this.#store.setMapLabels(labels);
        });
    }

    destroy(): void {
        if (this.#destroyed) {
            return;
        }
        this.#settle({ ok: false, code: 'error.generic' });
        this.#destroyed = true;
        this.#unsubscribe();
        this.#store.destroy();
        this.#teardown();
    }

    #settle(outcome: ViewerReady | null): void {
        if (this.#outcome !== null || outcome === null) {
            return;
        }
        this.#outcome = outcome;
        this.#resolve(outcome);
        const queued = this.#queue.splice(0);
        if (outcome.ok) {
            queued.forEach((action) => {
                action();
            });
        }
    }

    #run(action: () => void): void {
        if (this.#destroyed) {
            return;
        }
        if (this.#outcome === null) {
            this.#queue.push(action);
            return;
        }
        action();
    }
}
