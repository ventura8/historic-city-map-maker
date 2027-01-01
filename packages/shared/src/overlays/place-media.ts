/**
 * A place's media (`docs/research/M17-stories.md` §12, the owner 2026-11-22): what the place's sheet lists under Media,
 * sorted by kind. `maps` are the small-area map layers that name the place in `placeIds` (the 1906 exhibition plan of
 * Parcul Carol); `pictures` are the map pictures naming it, scans that are not on the map and open full size (the owner,
 * 2027-01-01), listed with the maps; `aerial`, `ground` and `interior` are photos of that kind. A photo is the place's when the place lists it
 * in `photoIds` (in that order, which the place editor sets) or when the photo names the place in `placeIds` (after them,
 * by year, then id). Unknown ids are skipped; nothing here reads more than the manifest.
 */
import { compareNewestFirst } from '../newest-first.js';
import { photoKindOf, type Layer, type Manifest, type Photo, type PhotoKind, type UnplacedPhoto } from '../schemas/manifest.js';
import { localized, translate, type ViewerLocale } from '../i18n/index.js';
import type { Poi, PoiCategory } from '../schemas/poi.js';

export { MAX_MEDIA_PLACES } from '../schemas/poi.js';

export const PLACE_MEDIA_KINDS = ['maps', 'plans', 'aerial', 'ground', 'interior'] as const;
export type PlaceMediaKind = (typeof PLACE_MEDIA_KINDS)[number];

/** M17 §14: one level of a building's plans, its plan layers and the interior photos taken on it. */
export interface PlanLevel {
    readonly order: number;
    readonly label: { readonly ro: string; readonly en?: string | undefined };
    readonly layers: readonly Layer[];
    readonly photos: readonly (Photo | UnplacedPhoto)[];
}

export interface PlaceMedia {
    /** Maps of the place without a level (plans of the area, the 1906 exhibition plan). */
    readonly maps: readonly Layer[];
    /** Map pictures of the place (`kind: 'map'`), shown with the maps; not one whose own layer is already in `maps`. */
    readonly pictures: readonly (Photo | UnplacedPhoto)[];
    /** M17 §14: the building's plans by level, lowest first. */
    readonly plans: readonly PlanLevel[];
    readonly aerial: readonly (Photo | UnplacedPhoto)[];
    readonly ground: readonly (Photo | UnplacedPhoto)[];
    readonly interior: readonly (Photo | UnplacedPhoto)[];
}

interface MediaSource {
    readonly layers: readonly Layer[];
    readonly photos: readonly (Photo | UnplacedPhoto)[];
}

const names = (item: { readonly placeIds?: readonly string[] | undefined }, placeId: string): boolean =>
    item.placeIds?.includes(placeId) === true;

/** The photos of `poi`: its own `photoIds` first, in order, then the photos naming it, each once. */
function placePhotos(poi: Pick<Poi, 'id' | 'photoIds'>, photos: MediaSource['photos']): (Photo | UnplacedPhoto)[] {
    const byId = new Map(photos.map((photo) => [photo.id, photo]));
    const listed = (poi.photoIds ?? []).flatMap((id) => byId.get(id) ?? []);
    const seen = new Set(listed.map((photo) => photo.id));
    const naming = photos.filter((photo) => !seen.has(photo.id) && names(photo, poi.id));
    return [...listed, ...naming].sort(compareNewestFirst);
}

/** `levels` with `layer` added to its level (the first label of an order names it). */
function withPlan(levels: Map<number, PlanLevel>, layer: Layer, level: NonNullable<Layer['level']>): void {
    const known = levels.get(level.order);
    const layers = known === undefined ? [layer] : [...known.layers, layer];
    levels.set(level.order, { order: level.order, label: known?.label ?? level.label, layers, photos: [] });
}

/** The leveled layers grouped by level, lowest first, each with the interior photos taken on it. */
function planLevels(layers: readonly Layer[], interior: readonly (Photo | UnplacedPhoto)[]): PlanLevel[] {
    const levels = new Map<number, PlanLevel>();
    for (const layer of layers) {
        if (layer.level !== undefined) {
            withPlan(levels, layer, layer.level);
        }
    }
    return [...levels.values()]
        .map((level) => ({ ...level, photos: interior.filter((photo) => photo.level === level.order) }))
        .toSorted((a, b) => a.order - b.order);
}

/** The map pictures among a place's `photos` that are not one of its `layers` already. */
function placePictures(photos: readonly (Photo | UnplacedPhoto)[], layers: readonly Layer[]): (Photo | UnplacedPhoto)[] {
    const shown = new Set(layers.map((layer) => layer.id));
    return photos.filter((photo) => photo.kind === 'map' && !('layerId' in photo && shown.has(photo.layerId ?? '')));
}

/** The media of `poi` in `source`, by kind; every list may be empty. */
export function placeMedia(poi: Pick<Poi, 'id' | 'photoIds'>, source: MediaSource): PlaceMedia {
    const photos = placePhotos(poi, source.photos);
    const ofKind = (kind: PhotoKind) => photos.filter((photo) => photoKindOf(photo) === kind);
    const layers = source.layers.filter((layer) => names(layer, poi.id)).toSorted(compareNewestFirst);
    return {
        maps: layers.filter((layer) => layer.level === undefined),
        pictures: placePictures(photos, layers),
        plans: planLevels(layers, ofKind('interior')),
        aerial: ofKind('aerial'),
        ground: ofKind('ground'),
        interior: ofKind('interior'),
    };
}

/** The kinds that have at least one item, in the sheet's order. */
export function placeMediaKinds(media: PlaceMedia): PlaceMediaKind[] {
    return PLACE_MEDIA_KINDS.filter((kind) => media[kind].length > 0 || (kind === 'maps' && media.pictures.length > 0));
}

/** M17 §15: the Layers panel's "Place media" category, off at first, one sub-group per kind of media. */
export const PLACE_MEDIA_CATEGORY = 'place-media';

/** A POI category's name in `locale`: the built-in "Place media" one from the catalogue, a city's own otherwise. */
export function categoryLabel(category: Pick<PoiCategory, 'id' | 'label'>, locale: ViewerLocale): string {
    return category.id === PLACE_MEDIA_CATEGORY ? translate(locale, 'layers.placeMedia') : localized(category.label, locale);
}

/** The sub-group of one kind of media in the "Place media" category (`media:maps`). */
export function placeMediaGroup(kind: PlaceMediaKind): string {
    return ['media', kind].join(':');
}

type MediaManifest = Pick<Manifest, 'layers' | 'photos' | 'unplaced' | 'pois' | 'poiCategories'>;

/** A map's footprint: its bounds as a closed ring; none without bounds. */
function footprint(layer: Layer): Poi['geometry'] | null {
    const bounds = layer.bounds;
    if (bounds === undefined) {
        return null;
    }
    const [[west, south], [east, north]] = bounds;
    const ring: [number, number][] = [
        [west, south],
        [east, south],
        [east, north],
        [west, north],
        [west, south],
    ];
    return { type: 'Polygon', coordinates: [ring] };
}

/** The map layers of one kind: the maps, the plans of every level, none for photos. */
function mapsOf(media: PlaceMedia, kind: PlaceMediaKind): readonly Layer[] {
    if (kind === 'plans') {
        return media.plans.flatMap((level) => level.layers);
    }
    return kind === 'maps' ? media.maps : [];
}

/**
 * The entries of one place in the category: its maps' footprints, else the place itself, once per kind it has. None is a
 * featured place: the place itself is, once (its list in Layers and its pin).
 */
function mediaEntries(poi: Poi, media: PlaceMedia): Poi[] {
    return placeMediaKinds(media).flatMap((kind) => {
        const entry = { ...poi, featured: false, category: PLACE_MEDIA_CATEGORY, group: placeMediaGroup(kind) };
        const shapes = mapsOf(media, kind).flatMap((layer) => footprint(layer) ?? []);
        return shapes.length === 0 ? [entry] : shapes.map((geometry) => ({ ...entry, geometry }));
    });
}

/** Every place's entries in the category. */
function allEntries(manifest: MediaManifest): Poi[] {
    const source = { layers: manifest.layers, photos: [...manifest.photos, ...(manifest.unplaced ?? [])] };
    return (manifest.pois ?? []).flatMap((poi) => mediaEntries(poi, placeMedia(poi, source)));
}

/**
 * The manifest with the "Place media" category (M17 §15): every place that has media, once per kind (a map's footprint for
 * maps and plans), each entry keeping its place's id so a click opens the place. Unchanged when no place has media or the
 * city already has a category of that id. The engine adds it after validation; it is never written to a manifest.
 */
export function withPlaceMedia<M extends MediaManifest>(manifest: M): M {
    const categories = manifest.poiCategories ?? [];
    const entries = categories.some((category) => category.id === PLACE_MEDIA_CATEGORY) ? [] : allEntries(manifest);
    if (entries.length === 0) {
        return manifest;
    }
    const category = {
        id: PLACE_MEDIA_CATEGORY,
        label: { ro: 'Media locurilor', en: 'Place media' },
        icon: 'photo_camera',
        color: '#6750A4',
        defaultOpacity: 1,
        defaultVisible: false,
    };
    const pois = manifest.pois ?? [];
    return { ...manifest, poiCategories: [...categories, category], pois: [...pois, ...entries] };
}
