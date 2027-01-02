/** The georeferencer store (`#/georef/<versionId>`, M3 §6, §10.4; A16 / A131). */

import {
    cityDocSchema,
    FIRESTORE_PATHS,
    imagerySettingsOf,
    isId,
    type CityDoc,
    type FittedTransform,
    type Gcp,
    type GeorefTransform,
    type LayerVersionDoc,
} from '@hcm/shared';
import type { AreaModule, AreaStore } from '../content/areas.js';
import { LiveDoc, type DocState } from '../content/doc.js';
import type { ContentServices } from '../content/services.js';
import { frameOf, type CityFrame } from '../layers/map-session.js';
import { Store } from '../state/store.js';
import { loadGeorefExtras, publishedOf, type ExtrasLoader } from './extras.js';
import { BaseLayers } from './base-layers.js';
import { baseOf, fitOf, ownFitOf, shownFit, versionThresholdM, type OwnFit } from './fit-view.js';
import { GeorefMap, referenceFrame } from './georef-map.js';
import { deviceRatio, georefPicturesOf, type GeorefPictures } from './georef-pictures.js';
import { showGhost, type GhostDeps } from './ghosts.js';
import { PairHistory } from './history.js';
import { moveGeo, movePixel, roundPixel, samePairs, unsaved, withPair, type GeoPosition, type PixelPosition } from './pairs.js';
import { georefIntentsOf, type GeorefIntentActions } from './intents.js';
import { ANIMATION_FRAME, linkedPanesOf, type FrameScheduler, type LinkedPanes } from './link.js';
import { keptRefusal, saveGeoref, savePointsGeoref, snapGeoref, type PersistHost } from './persist.js';
import { SheetDoc } from './sheet-doc.js';
import { dropGone, dropped, putBack, type MovingHost } from './moving.js';
import { PlacingMark } from './placing.js';
import { georefVersionOf, INITIAL_GEOREF, type GeorefIntents, type GeorefState, type GeorefVersion, type ReferenceKind } from './state.js';
import { Suggestions } from './suggestions.js';
import { errorsOf, tonesOf } from './tones.js';

const NOT_FOUND: Partial<GeorefState> = { notFound: true, doc: { status: 'ready', reconnecting: false, failure: null } };
/** The page opened at a version's address: an id that is no document id is not found at once. */
const openedAt = (id: string): Partial<GeorefState> => ({ versionId: id, ...(isId(id) ? {} : NOT_FOUND) });
/** No scan read yet: a pixel is only rounded. */
const UNBOUNDED = { width: Number.MAX_SAFE_INTEGER, height: Number.MAX_SAFE_INTEGER } as const;

class GeorefStore implements AreaStore<GeorefState, GeorefIntents> {
    readonly #services: ContentServices;
    readonly #cell: Store<GeorefState>;
    readonly #doc: SheetDoc;
    readonly #city: LiveDoc<CityDoc>;
    readonly #map: GeorefMap;
    readonly #pictures: GeorefPictures;
    readonly #suggestions = new Suggestions();
    readonly #placing: PlacingMark;
    readonly #extras: ExtrasLoader;
    readonly #link: LinkedPanes;
    readonly #ghost: GhostDeps;
    readonly #moving: MovingHost;
    readonly #bases: BaseLayers;
    #base: { readonly pairs: readonly Gcp[]; readonly transform: GeorefTransform } = { pairs: [], transform: 'affine' };
    readonly #history = new PairHistory();
    #transform: FittedTransform | null = null;
    #own: OwnFit | null = null;
    #cityFrame: CityFrame | null = null;
    readonly intents: GeorefIntents;
    /** The store's fit now (the linked views and the ghost read it). */
    readonly #fit = (): FittedTransform | null => this.#transform;
    /** The scan pane shows `scale` CSS px a scan pixel: past the preview's own device pixels the sharper scan is fetched. */
    readonly #zoomed = (scale: number): void => {
        this.#pictures.zoomed(this.#cell.state.version?.scan ?? null, scale, deviceRatio());
    };

    constructor(services: ContentServices, extras: ExtrasLoader, frame: FrameScheduler) {
        this.#services = services;
        this.#placing = new PlacingMark(services);
        this.#extras = extras;
        this.#cell = new Store<GeorefState>(INITIAL_GEOREF, services.log);
        const { store, clock, denied } = services;
        this.#doc = new SheetDoc({
            services,
            cell: this.#cell,
            changed: (state) => {
                this.#docChanged(state);
            },
        });
        this.#city = new LiveDoc({
            store,
            clock,
            denied,
            schema: cityDocSchema,
            changed: (state) => {
                this.#cityChanged(state);
            },
        });
        this.#map = new GeorefMap({
            ...{ maps: services.maps ?? null, locale: services.locale, log: services.log },
            status: (map) => {
                this.#cell.update({ map });
                this.#pictures.mapStatus(map);
            },
            clicked: (geo) => {
                this.#pickMap(geo);
            },
            moved: (id, geo) => {
                this.#edit(moveGeo(this.#cell.state.pairs, id, geo));
            },
            selected: (id) => {
                this.#cell.update({ selected: id });
            },
            viewed: (view) => {
                this.#link.map(view);
            },
            shown: (view) => {
                this.#link.seen(view);
            },
        });
        const transform = this.#fit;
        this.#link = linkedPanesOf({ ...{ services, extras, frame, map: this.#map, cell: this.#cell }, transform, zoomed: this.#zoomed });
        this.#ghost = { services, extras, cell: this.#cell, map: this.#map, transform };
        this.#pictures = georefPicturesOf(services, this.#map.overlays, this.#cell);
        this.#moving = {
            ...{ cell: this.#cell, map: this.#map },
            edit: (pairs) => {
                this.#edit(pairs);
            },
        };
        this.#bases = new BaseLayers({ services, cell: this.#cell, map: this.#map, raised: this.#warp });
        this.intents = georefIntentsOf(this.#intentActions());
    }

    get state(): GeorefState {
        return this.#cell.state;
    }

    subscribe(listener: (state: GeorefState) => void): () => void {
        return this.#cell.subscribe(listener);
    }

    open(params: readonly string[]): void {
        const id = params[0] ?? '';
        if (id === this.#cell.state.versionId && this.#doc.same(params[1])) {
            return;
        }
        this.close();
        this.#city.show(FIRESTORE_PATHS.city(this.#services.cityId));
        this.#bases.open();
        this.#cell.update(openedAt(id));
        if (isId(id)) {
            this.#doc.show(FIRESTORE_PATHS.layerVersion(this.#services.cityId, id), params[1]);
        }
    }

    close(): void {
        this.#doc.stop();
        this.#city.stop();
        this.#bases.close();
        this.#map.detach();
        this.#pictures.clear();
        this.#suggestions.reset();
        this.#placing.reset();
        this.#base = { pairs: [], transform: 'affine' };
        this.#history.clear();
        this.#transform = null;
        this.#own = null;
        const { thresholdM, linked, base, rotateLinked } = this.#cell.state;
        this.#cell.update({ ...INITIAL_GEOREF, thresholdM, linked, base, rotateLinked });
    }

    hasUnsavedChanges(): boolean {
        return this.#cell.state.dirty;
    }

    destroy(): void {
        this.close();
    }

    #intentActions(): GeorefIntentActions {
        return {
            services: this.#services,
            bases: this.#bases,
            cell: this.#cell,
            map: this.#map,
            pictures: this.#pictures,
            history: this.#history,
            doc: this.#doc,
            suggestions: this.#suggestions,
            link: this.#link,
            base: () => this.#base,
            edit: (pairs, remember = true) => {
                this.#edit(pairs, remember);
            },
            refit: (pairs, transform) => {
                this.#refit(pairs, transform);
            },
            pickScan: (pixel) => {
                this.#pickScan(pixel);
            },
            syncHalf: () => {
                this.#syncHalf();
            },
            zoomed: this.#zoomed,
            pickMap: (geo) => {
                this.#pickMap(geo);
            },
            addAtCentres: (pixel) => {
                this.#addAtCentres(pixel);
            },
            movePixel: (id, pixel) => {
                this.#movePixel(id, pixel);
            },
            select: (id) => {
                this.#select(id);
            },
            escape: () => {
                this.#escape();
            },
            setReference: (kind) => {
                this.#setReference(kind);
            },
            warp: () => {
                this.#warp();
            },
            showSuggestions: () => {
                this.#showSuggestions();
            },
            save: (pointsOnly) => (pointsOnly === true ? savePointsGeoref(this.#persistHost()) : this.#save()),
            snap: () => this.#snap(),
            excludeSheet: (excluded) => this.#doc.exclude(excluded),
            listSheets: () => this.#doc.list(),
        };
    }

    #docChanged(state: DocState<LayerVersionDoc>): void {
        const { doc, status, reconnecting, failure } = state;
        const version = doc === null ? null : georefVersionOf(doc.id, doc.data, this.#doc.box);
        this.#cell.update({ doc: { status, reconnecting, failure }, version, notFound: status === 'ready' && doc === null });
        if (doc !== null && version !== null) {
            this.#loaded(doc.data, version);
        }
    }

    #loaded(doc: LayerVersionDoc, version: GeorefVersion): void {
        this.#base = baseOf(doc);
        this.#own = ownFitOf(doc.georef);
        void this.#published(this.#own);
        this.#suggestions.load(doc);
        this.#frame();
        this.#pictures.load(version, this.#cell.state.reference);
        this.#cell.update({ reference: this.#pictures.reference });
        if (this.#cell.state.dirty) {
            this.#showSuggestions();
        } else {
            this.#refit(this.#base.pairs, this.#base.transform);
        }
    }

    async #published(own: OwnFit | null): Promise<void> {
        const shown = await publishedOf(this.#services, this.#extras, own);
        if (shown !== own && this.#own === own) {
            this.#own = shown;
            this.#refit(this.#cell.state.pairs, this.#cell.state.transform);
        }
    }

    #frame(): void {
        const frame = referenceFrame(this.#cell.state.version, this.#cityFrame?.bounds ?? null) ?? this.#cityFrame;
        if (frame !== null) {
            this.#map.setFrame(frame);
        }
    }

    #cityChanged(state: DocState<CityDoc>): void {
        const city = state.doc?.data;
        if (city !== undefined) {
            this.#cityFrame = frameOf(city);
            this.#suggestions.setCity(this.#cityFrame.bounds);
            this.#frame();
            this.#refit(this.#cell.state.pairs, this.#cell.state.transform);
        }
    }

    #pickScan(pixel: PixelPosition): void {
        if (dropped(this.#moving, 'scan', (id) => movePixel(this.#cell.state.pairs, id, this.#scanPixel(pixel)))) {
            return;
        }
        const { adding, half } = this.#cell.state;
        if (!adding) {
            return;
        }
        if (half !== null && 'geo' in half) {
            this.#complete(pixel, half.geo, true);
            return;
        }
        this.#cell.update({ half: { pixel: this.#scanPixel(pixel) }, pane: 'map' });
        this.#syncHalf();
    }

    #pickMap(geo: GeoPosition): void {
        if (dropped(this.#moving, 'map', (id) => moveGeo(this.#cell.state.pairs, id, geo))) {
            return;
        }
        const { adding, half } = this.#cell.state;
        if (!adding) {
            return;
        }
        if (half !== null && 'pixel' in half) {
            this.#complete(half.pixel, geo, true);
            return;
        }
        this.#cell.update({ half: { geo }, pane: 'scan' });
        this.#syncHalf();
    }

    #addAtCentres(pixel: PixelPosition): void {
        const centre = this.#map.centre;
        if (centre !== null) {
            this.#complete(pixel, centre, false);
        }
    }

    #complete(pixel: PixelPosition, geo: GeoPosition, select: boolean): void {
        const pairs = withPair(this.#cell.state.pairs, this.#scanPixel(pixel), geo);
        this.#cell.update({ half: null, selected: select ? (pairs.at(-1)?.id ?? null) : null });
        this.#syncHalf();
        this.#edit(pairs);
    }

    #escape(): void {
        if (this.#cell.state.moving !== null) {
            putBack(this.#moving);
            return;
        }
        if (this.#cell.state.half !== null) {
            this.#cell.update({ half: null });
            this.#syncHalf();
            return;
        }
        this.#select(null);
    }

    #scanPixel(pixel: PixelPosition): PixelPosition {
        const scan = this.#cell.state.version?.scan ?? UNBOUNDED;
        return roundPixel(pixel, scan.width, scan.height);
    }

    #movePixel(id: string, pixel: PixelPosition): void {
        this.#edit(movePixel(this.#cell.state.pairs, id, this.#scanPixel(pixel)));
    }

    #select(id: string | null): void {
        this.#cell.update({ selected: id });
        this.#map.showPairs(this.#cell.state.pairs, id);
    }

    #edit(pairs: readonly Gcp[], remember = true): void {
        if (this.#skipEdit(pairs, remember)) {
            return;
        }
        this.#history.note(this.#cell.state.pairs, remember);
        this.#refit(pairs, this.#cell.state.transform);
        const doc = this.#doc.state.doc;
        this.#placing.edited(doc === null ? null : doc.data);
    }

    #skipEdit(pairs: readonly Gcp[], remember: boolean): boolean {
        return this.#services.readOnly() || (remember && samePairs(pairs, this.#cell.state.pairs));
    }

    #refit(pairs: readonly Gcp[], transform: GeorefTransform): void {
        const dirty = this.#cell.state.marginChoice !== undefined || unsaved(this.#base, pairs, transform, this.#cell.state.area);
        // A hand-drawn plan is held to more than a frame (`versionThresholdM`); the city's settings may come after the version.
        const thresholdM = versionThresholdM(imagerySettingsOf(this.#city.state.doc?.data.imagery), this.#doc.state.doc?.data ?? null);
        const fitted = shownFit(fitOf(transform, pairs, thresholdM), this.#own, dirty, thresholdM);
        this.#transform = fitted.transform;
        const refusal = keptRefusal(this.#cell.state, pairs, transform);
        this.#cell.update({ pairs, transform, fit: fitted.view, dirty, canUndo: this.#history.canUndo, refusal, thresholdM });
        dropGone(this.#moving, pairs);
        this.#map.showPairs(pairs, this.#cell.state.selected);
        this.#map.setTones(tonesOf(fitted.view.residuals, thresholdM), errorsOf(fitted.view.residuals));
        this.#syncHalf();
        this.#showSuggestions();
        this.#warp();
    }

    #syncHalf(): void {
        const half = this.#cell.state.half;
        this.#map.setHalf(half !== null && 'geo' in half ? half.geo : null);
        void showGhost(this.#ghost);
    }

    #showSuggestions(): void {
        const suggestions = this.#suggestions.view(this.#cell.state.pairs, this.#transform);
        this.#cell.update({ suggestions });
        this.#map.showSuggestions(suggestions.pending, suggestions.selected);
    }

    readonly #warp = (): void => {
        const { version, showPreview, previewOpacity } = this.#cell.state;
        this.#pictures.warp(showPreview ? this.#transform : null, version?.scan ?? null, previewOpacity);
    };

    #setReference(kind: ReferenceKind): void {
        const version = this.#cell.state.version;
        if (version !== null) {
            this.#pictures.load(version, kind);
            this.#cell.update({ reference: this.#pictures.reference });
            this.#warp();
        }
    }

    #save(): Promise<boolean> {
        return saveGeoref(this.#persistHost());
    }

    #snap(): Promise<boolean> {
        return snapGeoref(this.#persistHost());
    }

    #persistHost(): PersistHost {
        return {
            services: this.#services,
            cell: this.#cell,
            history: this.#history,
            extras: this.#extras,
            base: () => this.#base,
            setBase: (value) => {
                this.#base = value;
            },
            transform: this.#fit,
            own: () => this.#own,
            setOwn: (value) => {
                this.#own = value;
            },
            refit: (pairs, transform) => {
                this.#refit(pairs, transform);
            },
        };
    }
}

export function georefModule(extras = loadGeorefExtras, frame = ANIMATION_FRAME): AreaModule<GeorefState, GeorefIntents> {
    return { area: 'georef', create: (services) => new GeorefStore(services, extras, frame) };
}

export const GEOREF_MODULE = georefModule();
