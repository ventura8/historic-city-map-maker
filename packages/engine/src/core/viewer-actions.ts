import type { DecodedHash, MapView, MessageKey, PhotoView, ViewerLocale } from '@hcm/shared';
import type { MapLabels } from '@hcm/shared/map-labels';
import type { AccentChoice } from '@hcm/ui';
import type { CameraOffset, Unsubscribe } from '@hcm/ui/map';

import type { CompassActions } from './compass.js';
import type { MyLocationState, SheetName, ThemeMode, ViewerState } from './state.js';

export interface ViewerActions {
    /** Fetch (or take the inline) manifest, check compat, validate, mount the map; errors land in state.error. */
    load(): Promise<void>;
    retry(): Promise<void>;
    setLocale(locale: ViewerLocale): void;
    setYear(year: number | null): void;
    /** V13: a date of the timeline's year picked: its layer's year on the timeline, that layer on top (V15). */
    pickLayer(layerId: string): void;
    /**
     * Any overlay id (layer, `photos`, POI category); without `visible` it toggles. The map follows; a layer switched on
     * moves the timeline to its year.
     */
    toggleOverlay(overlayId: string, visible?: boolean): void;
    /** A place category's sub-group on or off (`poi-groups.ts`); one turned on turns its category on. */
    toggleOverlayGroup(overlayId: string, group: string, visible: boolean): void;
    /** Live: the map follows on the next animation frame; `final` (slider released) also writes the hash. */
    setOverlayOpacity(overlayId: string, opacity: number, final?: boolean): void;
    openPhoto(photoId: string | null): void;
    /**
     * The photo sheet's Locate: the camera flies to the photo's place (a jump under reduced motion), zoomed in at least as far
     * as its view cone shows and no further than the city allows, the place `offset` px from the map's centre (beside the
     * sheet); a ring marks it until the camera moves again or a photo opens or closes. The URL hash follows the camera as
     * always. An unknown id, or no map, moves nothing.
     */
    locatePhoto(photoId: string, offset: CameraOffset): void;
    /** The open photo's thumbnail was decoded (`ok`) or failed (§76: `photo_timing`). */
    photoShown(ok: boolean): void;
    /** Opens the POI's details in the detail sheet (`sheet: 'poi'`); null closes; an unknown id is ignored. */
    openPoi(poiId: string | null): void;
    /** M17: the `stories` sheet with that story (null: their list), the timeline at its year; an unknown id says so. */
    openStory(storyId: string | null): void;
    /** The open photo's version (the URL hash's `pv=`). */
    setPhotoVersion(view: PhotoView): void;
    setLightbox(open: boolean): void;
    openSheet(sheet: SheetName): void;
    /** Minimizes the extra-large Layers pane to its rail (true) or restores it: for the session, not in the hash (V03). */
    setLayersHidden(hidden: boolean): void;
    /** Records the map's view (the `moveend` path); the camera does not move. */
    setView(view: MapView): void;
    /**
     * Moves the camera to `view` (animated unless reduced motion) and records it: "show my location" (CR-17). The URL hash
     * keeps the view it had until the camera moves elsewhere: the view is the visitor's position.
     */
    flyTo(view: MapView, shareView?: boolean): void;
    /**
     * The zoom buttons: one level in (`step` 1) or out (-1) from the camera's own zoom, animated unless reduced motion,
     * within the city's zoom range; at its end nothing moves. The hash follows from the camera's `moveend` (`setView`).
     */
    zoomBy(step: number): void;
    /** The visitor shared the page (Web Share or the clipboard): the `share` analytics event (CR-17). */
    logShare(): void;
    /** A pad or a games console's browser is in use: the `input_device` event, once a page each (V65). */
    logInput(device: 'gamepad' | 'console'): void;
    setWindowSize(width: number, height: number): void;
    setTheme(theme: ThemeMode): void;
    /** The theme's colours: the device's accent or the map's own, remembered for the city. */
    setAccent(accent: AccentChoice): void;
    setConsent(consent: 'granted' | 'denied'): void;
    showToast(key: MessageKey, params?: Readonly<Record<string, string>>): void;
    dismissToast(): void;
    /**
     * Applies a decoded URL hash (on load and on `hashchange`; decoded with the manifest's overlay ids as
     * `overlayIds`); opacities through `withHashOpacity`; unknown ids are ignored, an unknown photo shows a toast.
     */
    applyHash(hash: DecodedHash): void;
    /**
     * M4 (V06): compares the map with `layerId` (null: today) as the main side; a layer the manifest does not have is
     * ignored; `position` places the divider (default: where it was, else the middle). While open it changes the side.
     */
    openCompare(layerId: string | null, position?: number): void;
    /** M4: the divider's settled place (0 to 1, clamped); nothing while compare is closed. */
    setComparePosition(position: number): void;
    /** M4: closes compare; its second map goes with it. */
    closeCompare(): void;
    /** The basemap's own labels, on every map, live: a kind this basemap does not have, or no map yet, is ignored (V31). */
    setMapLabels(labels: Partial<MapLabels>): void;
    setFeaturedSites(visible: boolean): void;
    setTodayStreets(visible: boolean): void;
    resetLayers(): void;
    /** Design B: only the photos within `window` years of the year (one of `PHOTOS_NEAR_WINDOWS`), or every photo (null). */
    setPhotosNear(window: number | null): void;
    /** Turns the single-key shortcuts on or off (V36), and remembers it for the city. */
    setShortcuts(enabled: boolean): void;
    /** "Show my location" (V10): the visitor's position for the maps' blue dot, kept in memory only (never in the hash). */
    setMyLocation(myLocation: MyLocationState): void;
}

export interface ViewerStore extends ViewerActions, CompassActions {
    getState(): ViewerState;
    subscribe(listener: (state: ViewerState, previous: ViewerState) => void): Unsubscribe;
    destroy(): void;
}
