import type { Manifest, UnplacedPhoto } from './manifest.js';

export function mapPictures(manifest?: Manifest | null): UnplacedPhoto[] {
    return manifest?.unplaced?.filter((photo) => photo.kind === 'map') ?? [];
}

/** A range includes both printed years and each intervening year. */
export function pictureYears(photo: UnplacedPhoto): number[] {
    if (photo.year === undefined) {
        return [];
    }
    const start = photo.year;
    return Array.from({ length: (photo.yearEnd ?? start) - start + 1 }, (_, i) => start + i);
}

export function timelineEntries(manifest?: Manifest | null): { year: number }[] {
    const years = new Set(mapPictures(manifest).flatMap(pictureYears));
    return [...(manifest?.layers ?? []), ...Array.from(years, (year) => ({ year }))];
}
