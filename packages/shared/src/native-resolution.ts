/** Ground resolution of a 256-pixel Web Mercator tile at zoom zero, in metres per pixel. */
const EQUATOR_MPP = 156543.03;

export function supportedMaxZoom(groundMpp: number, lat: number): number | null {
    if (!Number.isFinite(groundMpp) || groundMpp <= 0 || !Number.isFinite(lat) || Math.abs(lat) >= 90) {
        return null;
    }
    return Math.floor(Math.log2(EQUATOR_MPP * Math.cos((lat * Math.PI) / 180)) - Math.log2(groundMpp));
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
