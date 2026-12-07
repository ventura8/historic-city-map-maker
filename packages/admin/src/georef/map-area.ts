/**
 * The georeferencer's Map area (`docs/research/M3-interfaces.md` §10.4, 2026-12-07): the rectangle of the scan that is the map, in
 * full-resolution scan pixels. Whatever lies outside it (a paper margin, a title strip, a legend) is cut off when the version is
 * drawn: Save turns the rectangle into the version's crop ring through the fit, and the pipeline's warp (`steps/warp.py`,
 * `gdalwarp -cutline`) leaves everything outside it transparent. The ring is the one `imagery.crop` and the layer's Crop already use.
 */
import type { CropRing, FittedTransform } from '@hcm/shared';

export interface MapArea {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
}

interface ScanSize {
    readonly width: number;
    readonly height: number;
}

/** The smallest side of an area, in scan pixels: a click or a slip of the hand is no area. */
export const MIN_AREA_SIDE = 8;

/** Points along each side of the ring: a spline's fit bends the straight sides of the rectangle (4 × 8 = 32 of at most 500 vertices). */
const EDGE_STEPS = 8;

const clampTo = (value: number, high: number): number => Math.min(Math.max(Math.round(value), 0), high);

/** The area in order (left before right, top before bottom), rounded and held inside the scan; null when a side is under `MIN_AREA_SIDE`. */
export function clampArea(area: MapArea, scan: ScanSize): MapArea | null {
    const left = clampTo(Math.min(area.left, area.right), scan.width);
    const right = clampTo(Math.max(area.left, area.right), scan.width);
    const top = clampTo(Math.min(area.top, area.bottom), scan.height);
    const bottom = clampTo(Math.max(area.top, area.bottom), scan.height);
    return right - left < MIN_AREA_SIDE || bottom - top < MIN_AREA_SIDE ? null : { left, top, right, bottom };
}

/** The area a drawn rectangle makes on the scan (null: nothing drawn, no scan, or the rectangle was dropped). */
export function areaFrom(drawn: MapArea | null, scan: ScanSize | null | undefined): MapArea | null {
    return drawn === null || scan === null || scan === undefined ? null : clampArea(drawn, scan);
}

/** The whole scan as an area (the typed fields' start). */
export function wholeScan(scan: ScanSize): MapArea {
    return { left: 0, top: 0, right: scan.width, bottom: scan.height };
}

/** The pixels along the rectangle's four sides, clockwise from its top-left corner, without repeating the first. */
function perimeter(area: MapArea): { readonly x: number; readonly y: number }[] {
    const [width, height] = [area.right - area.left, area.bottom - area.top];
    const sides = [
        (step: number) => ({ x: area.left + (width * step) / EDGE_STEPS, y: area.top }),
        (step: number) => ({ x: area.right, y: area.top + (height * step) / EDGE_STEPS }),
        (step: number) => ({ x: area.right - (width * step) / EDGE_STEPS, y: area.bottom }),
        (step: number) => ({ x: area.left, y: area.bottom - (height * step) / EDGE_STEPS }),
    ];
    return sides.flatMap((side) => Array.from({ length: EDGE_STEPS }, (_unused, step) => side(step)));
}

/** The version's crop ring for the area under the fit; null without an area or a fit, or where the fit gives no place. */
export function areaCropOf(area: MapArea | null, transform: Pick<FittedTransform, 'toGeo'> | null): CropRing | null {
    if (area === null || transform === null) {
        return null;
    }
    const ring = perimeter(area).map((pixel) => transform.toGeo(pixel));
    return ring.every((geo) => Number.isFinite(geo.lat) && Number.isFinite(geo.lng)) ? ring.map(({ lat, lng }) => ({ lat, lng })) : null;
}
