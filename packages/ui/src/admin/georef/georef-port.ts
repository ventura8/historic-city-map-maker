/**
 * What `<hcm-georef-page>` reads of the georeferencer (`packages/admin/src/georef/georef.ts`,
 * `docs/research/M3-interfaces.md` §10.4), mirrored structurally because `@hcm/ui` sits below `@hcm/admin`;
 * `packages/admin/test/app/admin-port.test.ts` checks that the real store satisfies it.
 */
import type { MapPort } from '../../map/map-port.js';
import type { BBox, Gcp, GeorefTransform, LayerVersionState } from '@hcm/shared';

import type { LoadStatusPort, StoreFailurePort } from '../area-port.js';
import type { AdminNoticeInputPort } from '../notice-port.js';
import type { MapStatusPort } from '../imagery/imagery-port.js';
import type { SuggestionsViewPort } from './suggestions-port.js';

export type ReferenceKindPort = 'osm' | 's2';

export interface PixelPositionPort {
    readonly x: number;
    readonly y: number;
}

interface GeoPositionPort {
    readonly lat: number;
    readonly lng: number;
}

/** What the scan pane shows: the full-resolution pixel at its centre and its CSS pixels per scan pixel. */
export interface ScanCameraPort {
    readonly centre: PixelPositionPort;
    readonly scale: number;
    /** How far the scan is turned in its pane, radians clockwise (absent: as it is). */
    readonly angle?: number;
}

/** The map area: the rectangle of the scan that is the map, in full-resolution scan pixels. */
export interface MapAreaPort {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
}

export type HalfPairPort = { readonly pixel: PixelPositionPort } | { readonly geo: GeoPositionPort };

/** What the context menu finds under a point of the map: the place, and the pair drawn within the hit radius. */
interface MapTargetPort {
    readonly geo: GeoPositionPort;
    readonly hit: string | null;
}

/** A point the context menu picked up: its end on `pane` follows the next click there. */
interface MovingPort {
    readonly id: string;
    readonly pane: 'scan' | 'map';
}

export interface GeorefVersionPort {
    readonly id: string;
    readonly layerId: string;
    readonly label: { readonly ro: string; readonly en?: string | undefined };
    readonly state: LayerVersionState;
    readonly scan: { readonly width: number; readonly height: number; readonly previewScale: number; readonly previewPath: string } | null;
    readonly reference: {
        readonly bounds: BBox;
        readonly osmPath: string | null;
        readonly s2Path: string | null;
        readonly s2Date: string | null;
    } | null;
    readonly marginMode?: 'edge' | 'hull' | 'off';
    readonly editable: boolean;
    /** The ring the version is already cut to (a map area saved before); null: none. */
    readonly crop?: readonly unknown[] | null;
    /** Where the city likely lies in the scan (its pixels): the scan pane opens there (null: on the whole scan). */
    readonly opening?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | null;
    /** M20 §19.13: an archive series; `stitchedOnly`, the picture shown is its joined sheets, to check (no points saved on it). */
    readonly series?: { readonly stitchedOnly: boolean };
}

interface FitViewPort {
    readonly refusal: 'too-few' | 'degenerate' | null;
    readonly fitRmseM: number | null;
    readonly checkpointRmseM: number | null;
    readonly checkpointCount: number;
    readonly residuals: Readonly<Record<string, number>>;
    readonly missing: Readonly<Record<GeorefTransform, number>>;
    /** The enabled pairs this transform still lacks before its error can be believed (0: enough). */
    readonly short: number;
    readonly overThreshold: boolean;
    readonly refitted: boolean;
}

type ScanImagePort = { readonly status: 'none' | 'loading' | 'failed' } | { readonly status: 'ready'; readonly url: string };

export interface GeorefViewState {
    readonly versionId: string | null;
    readonly doc: { readonly status: LoadStatusPort; readonly reconnecting: boolean; readonly failure: StoreFailurePort | null };
    readonly notFound: boolean;
    readonly version: GeorefVersionPort | null;
    readonly scan: ScanImagePort;
    /** The sharper scan once the pane zoomed past the preview: its tiles' file and its pixels per scan pixel. */
    /** The city's published layers, oldest first, and the one the map pane shows under the pairs (null: the reference alone). */
    readonly baseLayers: readonly { readonly id: string; readonly label: GeorefVersionPort['label']; readonly year: number }[];
    readonly osmStreets: boolean;
    readonly base: string | null;
    readonly scanDetail: { readonly file: Blob; readonly scale: number } | null;
    readonly reference: ReferenceKindPort | null;
    readonly pairs: readonly Gcp[];
    readonly adding: boolean;
    readonly half: HalfPairPort | null;
    /** Where the pairs so far expect the half pair's other end (a dashed ring on the other pane). */
    readonly ghost: HalfPairPort | null;
    /** The context menu's Move this point: the pair whose end the next click drops (Esc cancels). */
    readonly moving: MovingPort | null;
    readonly selected: string | null;
    readonly transform: GeorefTransform;
    readonly fit: FitViewPort;
    readonly thresholdM: number;
    readonly dirty: boolean;
    /** Undo has a remembered pair edit (up to 50). */
    readonly canUndo: boolean;
    readonly saving: boolean;
    readonly refusal: AdminNoticeInputPort | null;
    readonly saved: string | null;
    readonly showPreview: boolean;
    readonly previewOpacity: number;
    readonly map: MapStatusPort;
    readonly pane: 'scan' | 'map';
    /** M4: the matcher's suggestions still to decide. */
    readonly suggestions: SuggestionsViewPort;
    /** Link the views (it acts once a fit exists). */
    readonly linked: boolean;
    /** Where the linked map last put the scan pane. */
    readonly scanFollow: ScanCameraPort | null;
    /** The panes turn together once a fit exists. */
    readonly rotateLinked: boolean;
    /** M20 §24: the sheet of a series fitted on its own; absent or null: the whole map. */
    readonly sheet?: SheetPort | null;
    /** M20 §24: the route names a sheet not listed yet. */
    readonly sheetMissing?: boolean;
    /** The Map area tool is open: a drag on the scan draws the rectangle. */
    readonly marginChoice?: 'edge' | 'hull' | 'off' | undefined;
    readonly areaTool?: boolean;
    /** The map area drawn and not saved yet (null: none). */
    readonly area?: MapAreaPort | null;
    /** The last rectangle was dropped (too small or outside the scan). */
    readonly areaRefused?: boolean;
}

/** M20 §24: the sheet being fitted, its place in the series and its error (metres; null: none known). */
export interface SheetPort {
    readonly id: string;
    readonly name: string;
    readonly excluded: boolean;
    readonly errorM: number | null;
    readonly position: number;
    readonly total: number;
    readonly previous: string | null;
    readonly next: string | null;
}

export interface GeorefIntentsPort {
    retry(): void;
    setAdding(adding: boolean): void;
    setMarginMode?(mode: 'edge' | 'hull' | 'off'): void;
    setAreaTool?(on: boolean): void;
    setArea?(area: MapAreaPort | null): void;
    pickScan(pixel: PixelPositionPort): void;
    addAtCentres(pixel: PixelPositionPort): void;
    movePixel(id: string, pixel: PixelPositionPort): void;
    moveGeo(id: string, geo: GeoPositionPort): void;
    select(id: string | null): void;
    remove(id: string): void;
    /** The map pane shows a published layer under the pairs (null: the reference alone). */
    setOsmStreets(visible: boolean): void;
    setBase(id: string | null): void;
    /** The panes turn together, or each on its own. */
    setRotateLinked(linked: boolean): void;
    compassMap?(): MapPort | null;
    /** Turns the map by `degrees` clockwise on the screen; null: north up. */
    rotateMap(degrees: number | null): void;
    /** Find a place: places by name within the city; rejects when the search failed. */
    readonly searchPlaces?: (query: string, signal: AbortSignal) => Promise<readonly PlaceFoundPort[]>;
    /** The map goes to a place found. */
    goToPlace?(center: readonly [number, number]): void;
    toggle(id: string): void;
    cancelHalf(): void;
    /** The context menu's Add a point here: Add pairs on, then that end exactly as a click there. */
    addAt(end: HalfPairPort): void;
    /** The context menu's Move this point: the pair's end on `pane` follows the next click there. */
    pickUp(id: string, pane: 'scan' | 'map'): void;
    /** The place and the pair under a point of the map's box (CSS px from its corner); null without a map. */
    mapTarget(point: PixelPositionPort): MapTargetPort | null;
    acceptSuggestion(id: string): void;
    acceptAllSuggestions(): void;
    rejectSuggestion(id: string): void;
    selectSuggestion(id: string | null): void;
    setTransform(kind: GeorefTransform): void;
    setReference(kind: ReferenceKindPort): void;
    setPreviewOpacity(percent: number): void;
    togglePreview(show: boolean): void;
    setPane(pane: 'scan' | 'map'): void;
    save(): Promise<boolean>;
    /** Stores the pairs on the version without starting a run. */
    savePoints?(): Promise<boolean>;
    /** M16: the points placed since the page opened, snapped into a new version of a published or waiting one. */
    snap(): Promise<boolean>;
    /** M20 §24: Exclude sheet, or bring it back. */
    excludeSheet?(excluded: boolean): Promise<boolean>;
    /** M20 §24: List the sheets. */
    listSheets?(): Promise<boolean>;
    discard(): void;
    /** The last change to the pairs taken back (an add, a move, a removal), one step at a time. */
    undo(): void;
    attachMap(container: HTMLElement): void;
    zoomBy(delta: number): void;
    setMapFocus(focused: boolean): void;
    nudgeMap(dx: number, dy: number): void;
    setLinked(linked: boolean): void;
    scanMoved(camera: ScanCameraPort): void;
}

/** A place Find a place found (Mapbox's geocoder, never stored). */
export interface PlaceFoundPort {
    readonly id: string;
    readonly title: string;
    readonly subtitle: string;
    readonly center: readonly [number, number];
}
