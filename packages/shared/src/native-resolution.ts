import type { ResolutionConcern } from './schemas/imagery-archive.js';

export { RESOLUTION_CONCERNS } from './schemas/imagery-archive.js';

/** Ground resolution of a 256-pixel Web Mercator tile at zoom zero, in metres per pixel. */
const EQUATOR_MPP = (2 * Math.PI * 6378137) / 256;
const MAX_PIXEL_RATIO = 1.25;

export function supportedMaxZoom(groundMpp: number, lat: number): number | null {
    if (!Number.isFinite(groundMpp) || groundMpp <= 0 || !Number.isFinite(lat) || Math.abs(lat) >= 90) {
        return null;
    }
    const zoomZero = EQUATOR_MPP * Math.cos((lat * Math.PI) / 180);
    return Math.min(22, Math.ceil(Math.log2(zoomZero) - Math.log2(groundMpp) - Math.log2(MAX_PIXEL_RATIO)));
}

export function maxzoomShortfall(layerMaxzoom: number, supported: number | null): boolean {
    return (
        Number.isInteger(layerMaxzoom) &&
        layerMaxzoom >= 0 &&
        supported !== null &&
        Number.isInteger(supported) &&
        layerMaxzoom < supported - 1
    );
}

/** The latitude factor cancels when the pixel size is already in projected metres. */
export function rasterMaxZoom(crsMetresPerPixel: number): number | null {
    return supportedMaxZoom(crsMetresPerPixel, 0);
}

/** M20 §30: why Approve waits for the owner's confirmation of an archive version's resolution; `maxzoom-short` is measured here. */
export type LowResolutionReason = ResolutionConcern | 'maxzoom-short';

/** The parts of a version (its document or the admin's view of it) the resolution check reads. */
export interface ResolutionFacts {
    readonly origin: string;
    readonly nativeResolution?:
        { readonly crsMetresPerPixel: number; readonly concerns?: readonly ResolutionConcern[] | undefined } | undefined;
    readonly output?: { readonly maxzoom: number } | null | undefined;
}

/**
 * M20 §30 (the 1:2000 plan of 1994): an archive version's reasons to wait for the owner's confirmation before it publishes: the
 * pipeline's concerns, and a deepest zoom more than one level short of what its pixels hold. Other origins have none.
 */
export function resolutionConcerns(version: ResolutionFacts): readonly LowResolutionReason[] {
    const measured = version.nativeResolution;
    return version.origin === 'archive' && measured !== undefined ? measuredConcerns(measured, version.output?.maxzoom) : [];
}

/** The pipeline's concerns, then `maxzoom-short` when the deepest zoom stops more than one level short of the pixels. */
function measuredConcerns(measured: NonNullable<ResolutionFacts['nativeResolution']>, maxzoom: number | undefined): LowResolutionReason[] {
    const short = maxzoomShortfall(maxzoom ?? Number.NaN, rasterMaxZoom(measured.crsMetresPerPixel));
    return [...(measured.concerns ?? []), ...(short ? (['maxzoom-short'] as const) : [])];
}
