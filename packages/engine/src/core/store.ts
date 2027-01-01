/**
 * The viewer store (docs/research/M1-interfaces.md §6): one observable state, the actions that change it, and the
 * map, the URL hash, the stored preferences and telemetry kept in step with it. Pure transitions live in `state.ts`,
 * `url-sync.ts` and the overlay model of @hcm/shared; the boot sequence (manifest, hash, preferences, map) is in
 * `boot.ts`. Every action ignores what it cannot apply (an unknown id, a call before the manifest) instead of throwing.
 */
import { clamp, encodeHash, linkedPictureLayer, mapPictures } from '@hcm/shared';
import type { DecodedHash, LngLat, MapView, MessageKey, PhotoView, UnplacedPhoto, ViewerLocale } from '@hcm/shared';
import { Listeners, type CameraOffset, type Unsubscribe } from '@hcm/ui/map';

import type { Measurement } from '../telemetry/telemetry-port.js';
import { Boot, type BootHost } from './boot.js';
import { CompareDriver, type CompareDriverHost } from './compare-driver.js';
import { faceBearing, resetNorth, watchCamera, zoomBy, type CompassActions } from './compass.js';
import { inputLogger, measureToast, shareLogger } from './viewer-analytics.js';
import { withWindowSize } from './window-size.js';
import type { MountedMap } from './compare-port.js';
import type { ViewerDeps } from './deps.js';
import { LayerActions } from './layer-actions.js';
import { LocaleSwitch } from './locale-switch.js';
import { Preferences } from './preferences.js';
import { accentChooser, themeChooser } from './theme-choice.js';
import {
    comparePosition,
    hasPoi,
    isCompareLayer,
    locateTarget,
    sheetAfterClosing,
    withStory,
    type MyLocationState,
    type SheetName,
    type ViewerState,
} from './state.js';
import { encodeViewerHash, HashWriter } from './url-sync.js';
import type { ViewerStore } from './viewer-actions.js';
import { WikipediaFollower } from './wikipedia.js';

/** `#ring` while Show on map starts the camera. */
const LOCATING = -1;

export type { ViewerActions, ViewerStore } from './viewer-actions.js';
export type { ViewerDeps, ViewerLocation } from './deps.js';
export type { SheetName, ThemeMode, ViewerError, ViewerState, ViewerStatus } from './state.js';
export { PHOTO_YEAR_WINDOW } from './timeline.js';

function mapPicture(state: ViewerState, photoId: string | null): UnplacedPhoto | undefined {
    return mapPictures(state.manifest).find((photo) => photo.id === photoId);
}

/** Closing a lightbox with no photo sheet behind it: a map picture's, which closes the picture. */
function closesMapPicture(state: ViewerState, open: boolean): boolean {
    return !open && state.lightbox && (state.sheet === 'none' || mapPicture(state, state.selectedPhotoId) !== undefined);
}

/** A map picture in the lightbox; opened from its place's sheet, the sheet stays under it and closing it returns there. */
function withMapPicture(state: ViewerState, picture: UnplacedPhoto): ViewerState {
    const place = state.sheet === 'poi' && picture.placeIds?.includes(state.selectedPoiId ?? '') === true;
    const behind = place ? {} : { selectedPoiId: null, sheet: 'none' as const };
    return { ...state, ...behind, selectedPhotoId: picture.id, photoVersion: null, lightbox: true };
}

function lightboxed(state: ViewerState, open: boolean): ViewerState {
    return open === state.lightbox ? state : { ...state, lightbox: open };
}

class Store extends LayerActions implements ViewerStore, BootHost, CompareDriverHost {
    readonly deps: ViewerDeps;
    readonly preferences: Preferences;
    readonly hash: HashWriter;
    readonly #listeners: Listeners<[ViewerState, ViewerState]>;
    readonly #boot: Boot;
    readonly #compare: CompareDriver;
    readonly #wikipedia = new WikipediaFollower(this);
    readonly #unsubscribe: Unsubscribe[] = [];
    #state: ViewerState;
    #destroyed = false;
    readonly #locale: LocaleSwitch;
    /** Show my location's flight is under way: its own `moveend` keeps the hash's view wherever the flight ended. */
    #flying = false;
    /**
     * Show on map's ring: 2 while its flight is under way (that flight's own `moveend` keeps it), 1 while it shows, 0 without;
     * `LOCATING` while the camera starts, when Mapbox's `moveend`s are the stopped move's and a jump's own (they keep it).
     */
    #ring = 0;

    constructor(deps: ViewerDeps) {
        super();
        this.deps = deps;
        this.preferences = new Preferences(deps.storage, deps.log);
        this.#listeners = new Listeners((error) => {
            deps.log.error('state listener failed', { error: String(error) });
        });
        this.#boot = new Boot(this);
        this.#compare = new CompareDriver(this);
        this.#locale = new LocaleSwitch(this, (locale) => this.#boot.catalogue(locale));
        this.#state = this.#boot.initialState();
        this.hash = new HashWriter(deps.location, () => encodeViewerHash(this.#state, this.#boot.defaultLocale));
        this.#unsubscribe.push(
            deps.telemetry.onConsentChange((consent) => {
                this.set({ ...this.#state, consent });
            }),
        );
        const optional = [
            deps.colorScheme?.subscribe((systemDark) => {
                this.set({ ...this.#state, systemDark });
            }),
            deps.location.subscribe?.(() => {
                this.#boot.applyLocationHash();
            }),
        ];
        this.#unsubscribe.push(...optional.filter((stop) => stop !== undefined));
    }

    get destroyed(): boolean {
        return this.#destroyed;
    }

    getState(): ViewerState {
        return this.#state;
    }

    /** The one place the state changes: the map follows, then the subscribers, then telemetry's context. */
    set(next: ViewerState): void {
        const previous = this.#state;
        if (next === previous || this.#destroyed) {
            return;
        }
        if (next.planId !== undefined && next.sheet !== 'poi') {
            next = { ...next, planId: undefined };
        }
        this.#state = next;
        this.#boot.followState(previous, next);
        this.#compare.follow(next);
        this.#listeners.emit(next, previous);
        this.#wikipedia.follow(previous, next);
    }

    mountedMap(): MountedMap | null {
        return this.#boot.mountedMap();
    }

    subscribe(listener: (state: ViewerState, previous: ViewerState) => void): Unsubscribe {
        return this.#listeners.add(listener);
    }

    load(): Promise<void> {
        return this.#boot.load();
    }

    readonly retry = (): Promise<void> => this.#boot.load();

    /** The visitor's language, once its texts are here (`locale-switch.ts`). */
    setLocale(locale: ViewerLocale): void {
        this.#locale.choose(locale);
    }

    openPhoto(photoId: string | null): void {
        const linked = linkedPictureLayer(this.#state.manifest, photoId);
        if (linked !== undefined) {
            this.pickLayer(linked);
            return;
        }
        this.#unmark();
        const state = this.#state;
        const picture = mapPicture(state, photoId);
        if (photoId === null) {
            this.set({ ...state, selectedPhotoId: null, lightbox: false, sheet: sheetAfterClosing(state.sheet, 'photo') });
        } else if (picture !== undefined) {
            this.set(withMapPicture(state, picture));
        } else if (!this.#openPlacedPhoto(photoId)) {
            return;
        }
        this.hash.schedule();
    }

    /** Opens a photo with a marker on its sheet; false (with a toast) when the manifest has none by that id. */
    #openPlacedPhoto(photoId: string): boolean {
        const state = this.#state;
        if (state.manifest?.photos.some((photo) => photo.id === photoId) !== true) {
            this.showToast('error.unknownPhoto');
            return false;
        }
        if (photoId !== state.selectedPhotoId) {
            this.#measure({ kind: 'start', what: 'photo' });
            this.set({ ...state, selectedPhotoId: photoId, selectedPoiId: null, lightbox: false, sheet: 'photo' });
            this.deps.telemetry.logEvent({ name: 'photo_open', photoId });
        }
        return true;
    }

    locatePhoto(photoId: string, offset: CameraOffset): void {
        const target = this.#boot.mountedMap() === null ? null : locateTarget(this.#state, photoId);
        if (target !== null) {
            // Mapbox stops the move under way first, firing its `moveend` at once, and a jump fires its own before returning.
            this.#ring = LOCATING;
            this.#ring = this.#boot.flyMap(target, { offset }) ? 2 : 1;
            this.set({ ...this.#state, photoMark: target.center });
        }
    }

    /** Takes Show on map's ring away, if it shows. */
    #unmark(): void {
        this.#ring = 0;
        if (this.#state.photoMark !== null) {
            this.set({ ...this.#state, photoMark: null });
        }
    }

    /** The ring after a camera move: kept by the flight's own `moveend` (and while the camera starts), gone after the next. */
    #markAfterMove(mark: LngLat | null): LngLat | null {
        if (this.#ring === 2) {
            this.#ring = 1;
        } else if (this.#ring === 1) {
            this.#ring = 0;
            return null;
        }
        return mark;
    }

    /** A field measurement for telemetry (§76; a telemetry without `measure` takes none). */
    #measure(measurement: Measurement): void {
        this.deps.telemetry.measure?.(measurement);
    }

    /** The photo sheet's thumbnail was decoded or failed: the `photo_timing` field measurement ends. */
    photoShown(ok: boolean): void {
        this.#measure({ kind: 'end', what: 'photo', ok });
    }

    openPoi(poiId: string | null): void {
        const state = this.#state;
        if (poiId === null) {
            this.set({ ...state, selectedPoiId: null, sheet: sheetAfterClosing(state.sheet, 'poi') });
            this.hash.schedule();
            return;
        }
        if (poiId === state.selectedPoiId || !hasPoi(state, poiId)) {
            return;
        }
        this.set({ ...state, selectedPoiId: poiId, selectedPhotoId: null, lightbox: false, planId: undefined, sheet: 'poi' });
        this.deps.telemetry.logEvent({ name: 'poi_open', poiId });
        this.hash.schedule();
    }

    openStory(storyId: string | null): void {
        const next = withStory(this.#state, storyId);
        if (next === null) {
            this.showToast('error.unknownStory');
            return;
        }
        this.set(next);
        if (storyId !== null) {
            this.deps.telemetry.logEvent({ name: 'story_open', storyId });
        }
        this.hash.schedule();
    }

    /** The version of the open photo the visitor picked; the URL hash keeps it (`pv=`). */
    setPhotoVersion(view: PhotoView): void {
        this.set({ ...this.#state, photoVersion: view });
        this.hash.schedule();
    }

    setLightbox(open: boolean): void {
        const state = this.#state;
        // A map picture shows only in the lightbox: closing it closes the picture.
        if (closesMapPicture(state, open)) {
            this.openPhoto(null);
            return;
        }
        if (!open || state.selectedPhotoId !== null) {
            this.set(lightboxed(state, open));
        }
    }

    openSheet(sheet: SheetName): void {
        const state = this.#state;
        if (sheet === state.sheet) {
            return;
        }
        const keepPhoto = sheet === 'photo' ? state.selectedPhotoId : null;
        const keepPoi = sheet === 'poi' ? state.selectedPoiId : null;
        this.set({ ...state, sheet, selectedPhotoId: keepPhoto, selectedPoiId: keepPoi, lightbox: false });
        this.hash.schedule();
    }

    setLayersHidden(layersHidden: boolean): void {
        this.set({ ...this.#state, layersHidden });
    }

    setView(view: MapView): void {
        const state = this.#state;
        // The hash's held view stays while the camera is where Show my location brought it: the flight's own `moveend`
        // (a pane opened mid-flight ends it off the position, half the width the map lost: Mapbox keeps the start's
        // centre point), then the same view at the hash's precision (a resize); it goes once the visitor moved it.
        const held = this.#flying || encodeHash({ view }) === encodeHash({ view: state.view });
        this.#flying = false;
        const photoMark = this.#markAfterMove(state.photoMark);
        this.set({ ...state, view, photoMark, hashView: held ? state.hashView : undefined });
        this.hash.schedule();
    }

    /** The camera goes to the visitor's position: the hash keeps the view it had until the camera moves again. */
    flyTo(view: MapView, shareView = false): void {
        const state = this.#state;
        this.set({ ...state, view, hashView: shareView ? undefined : (state.hashView ?? state.view) });
        this.#flying = true;
        this.#boot.flyMap(view);
    }

    readonly resetNorth: CompassActions['resetNorth'] = () => resetNorth(this.deps.map, this.#boot, this.deps.telemetry);
    readonly faceBearing: CompassActions['faceBearing'] = (bearing) => faceBearing(this.deps.map, this.#boot, bearing);
    readonly watchCamera: CompassActions['watchCamera'] = (listener) => watchCamera(this.deps.map, listener);

    zoomBy(step: number): void {
        zoomBy(this.deps.map, this.#boot, this.#state.manifest?.city, step);
    }

    readonly logShare: ViewerStore['logShare'] = shareLogger(() => this.deps.telemetry);

    /** A pad or a games console's browser, reported once a page each (V65; `input_device`, after consent). */
    readonly logInput: ViewerStore['logInput'] = inputLogger(() => this.deps.telemetry);

    setWindowSize(width: number, height: number): void {
        const next = withWindowSize(this.#state, width, height);
        if (next !== this.#state) {
            this.set(next);
        }
    }

    readonly setTheme: ViewerStore['setTheme'] = themeChooser(this);
    readonly setAccent: ViewerStore['setAccent'] = accentChooser(this);

    setConsent(consent: 'granted' | 'denied'): void {
        this.deps.telemetry.setConsent(consent);
    }

    showToast(key: MessageKey, params?: Readonly<Record<string, string>>): void {
        this.set({ ...this.#state, toast: params === undefined ? { key } : { key, params } });
        measureToast(this.deps.telemetry, key);
    }

    dismissToast(): void {
        if (this.#state.toast !== null) {
            this.set({ ...this.#state, toast: null });
        }
    }

    applyHash(hash: DecodedHash): void {
        this.#boot.applyHash(hash);
    }

    openCompare(layerId: string | null, position?: number): void {
        const state = this.#state;
        if (state.manifest === null || !isCompareLayer(state.manifest, layerId)) {
            return;
        }
        if (state.compare === null) {
            this.#measure({ kind: 'start', what: 'compare' });
        }
        this.set({ ...state, compare: { layerId, position: comparePosition(state, position) } });
        if (state.compare === null) {
            this.deps.telemetry.logEvent({ name: 'compare_open' });
        }
        this.hash.schedule();
    }

    setComparePosition(position: number): void {
        const compare = this.#state.compare;
        const settled = clamp(position, 0, 1);
        const moved = compare !== null && settled !== compare.position;
        this.setHashed(moved ? { ...this.#state, compare: { ...compare, position: settled } } : this.#state);
    }

    /** Swipe compare's second map is ready (or failed): the `compare_timing` field measurement ends. */
    compareReady(ok: boolean): void {
        this.#measure({ kind: 'end', what: 'compare', ok });
    }

    closeCompare(): void {
        this.setHashed(this.#state.compare === null ? this.#state : { ...this.#state, compare: null });
    }

    setShortcuts(enabled: boolean): void {
        this.set({ ...this.#state, shortcuts: enabled });
        this.preferences.set(this.#state.manifest?.city.id ?? this.deps.config.cityId, 'shortcuts', enabled ? null : 'off');
    }

    setMyLocation(myLocation: MyLocationState): void {
        this.set({ ...this.#state, myLocation });
    }

    destroy(): void {
        if (this.#destroyed) {
            return;
        }
        this.#destroyed = true;
        this.hash.cancel();
        this.#compare.destroy();
        this.#boot.destroy();
        for (const unsubscribe of this.#unsubscribe) {
            unsubscribe();
        }
        this.#listeners.clear();
        this.deps.telemetry.destroy();
    }
}

/** The store of one viewer; `destroy` also removes the map and telemetry it was given. */
export function createViewerStore(deps: ViewerDeps): ViewerStore {
    return new Store(deps);
}
