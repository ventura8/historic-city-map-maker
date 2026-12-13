import { isFeaturedPoi } from './place-facts.js';
import type { Layer, Manifest, UnplacedPhoto } from './manifest.js';

export function mapPictures(manifest?: Manifest | null): UnplacedPhoto[] {
    return manifest?.unplaced?.filter((photo) => photo.kind === 'map') ?? [];
}

/** The listed layer a map picture is shown as (its `layerId`), or undefined when it has none the manifest lists. */
export function pictureLayerId(manifest: Manifest | null | undefined, photo: Pick<UnplacedPhoto, 'layerId'>): string | undefined {
    const { layerId } = photo;
    return layerId !== undefined && manifest?.layers.some((layer) => layer.id === layerId) === true ? layerId : undefined;
}

/** The map pictures the timeline lists on their own: those not shown on the map as a layer. */
export function listedMapPictures(manifest?: Manifest | null): UnplacedPhoto[] {
    const featured = (manifest?.pois ?? []).filter(isFeaturedPoi);
    const places = new Set(featured.map((poi) => poi.id));
    return mapPictures(manifest).filter(
        (photo) => !photo.placeIds?.some((id) => places.has(id)) && pictureLayerId(manifest, photo) === undefined,
    );
}

/** A range includes both printed years and each intervening year. */
export function pictureYears(photo: UnplacedPhoto): number[] {
    if (photo.year === undefined) {
        return [];
    }
    const start = photo.year;
    return Array.from({ length: (photo.yearEnd ?? start) - start + 1 }, (_, i) => start + i);
}

export function timelineLayers(manifest?: Manifest | null): Layer[] {
    return manifest?.layers.filter((layer) => !layer.placeIds?.length) ?? [];
}

export function timelineEntries(manifest?: Manifest | null): { year: number }[] {
    const years = new Set(listedMapPictures(manifest).flatMap(pictureYears));
    return [...timelineLayers(manifest), ...Array.from(years, (year) => ({ year }))];
}

/** The layer a map picture `photoId` opens instead of itself (the same scan on the map), or undefined. */
export function linkedPictureLayer(manifest: Manifest | null | undefined, photoId: string | null): string | undefined {
    const picture = mapPictures(manifest).find((photo) => photo.id === photoId);
    return picture === undefined ? undefined : pictureLayerId(manifest, picture);
}
