/**
 * Automatic ground-control-point suggestions (M4; `docs/research/M4-interfaces.md` §2). The pipeline's `georef` step
 * matches the scan, pre-warped with the corner guess, against Sentinel-2 (CLAHE, then SIFT, or ORB where SIFT finds too
 * little, RANSAC) and against OpenStreetMap's lines (a distance field, tile by tile). A pair at or above
 * `AUTO_GCP_MIN_CONFIDENCE` joins the fit on its own (`georef.gcps`, origin `auto`, its confidence as `score`); one below
 * it is only a **suggestion** (`layerVersion.suggestions`), which the georeferencer shows and the admin accepts, rejects
 * or accepts all, and which is never saved without that click and Save. `pipeline/tests/contracts/autogcp.json` holds
 * these constants for the Python side.
 */
import { z } from 'zod';

import { distanceMeters } from '../geo/bearing.js';
import { bboxCenter, bboxContains, type BBox } from '../geo/bbox.js';
import { clamp, toDegrees, toRadians, type LngLat } from '../geo/math.js';
import { timestampSchema } from './firestore-common.js';
import { gcpSchema, MAX_GCPS, type Gcp } from './georef.js';
import { coded } from './primitives.js';

/** The feature matcher that produced the suggestions: SIFT, or ORB when SIFT found too few keypoints; `junctions` for a drawn map's street junctions (M20 §3 c). */
export const AUTO_GCP_METHODS = ['sift', 'orb', 'junctions'] as const;

/** What the scan was matched against: Sentinel-2 L2A true colour, OpenStreetMap's lines as a distance field. */
export const MATCH_CHANNELS = ['s2', 'osm'] as const;

/** From this confidence (0 to 1) a pair joins the fit without a click; below it, it is a suggestion only. */
export const AUTO_GCP_MIN_CONFIDENCE = 0.6;

/** Below this confidence a candidate is dropped, not even suggested. */
export const AUTO_GCP_SUGGEST_MIN = 0.3;

/** The share of confident pairs held out as true checkpoints (disabled) once there are at least `CHECKPOINT_MIN_PAIRS`. */
export const AUTO_GCP_CHECKPOINT_SHARE = 0.2;
export const CHECKPOINT_MIN_PAIRS = 15;

/** The suggestions kept for the georeferencer, best first. */
export const MAX_SUGGESTIONS = 100;

/** The side of a matching tile of the pre-warped scan, in reference pixels (10 m): 2.56 km. */
export const AUTO_GCP_TILE_PX = 256;

function idsAreUnique(gcps: readonly Gcp[]): boolean {
    return new Set(gcps.map((gcp) => gcp.id)).size === gcps.length;
}

/** `cities/{city}/layerVersions/{version}.suggestions`: written by the pipeline's `georef` step only. */
export const gcpSuggestionsSchema = z.strictObject({
    method: z.enum(AUTO_GCP_METHODS),
    channels: z.array(z.enum(MATCH_CHANNELS)).min(1).max(MATCH_CHANNELS.length),
    generatedAt: timestampSchema,
    /** The confidence the fit took pairs from (`AUTO_GCP_MIN_CONFIDENCE` when the run used the default). */
    minConfidence: z.number().min(0).max(1),
    /** Matching tiles that gave a pair, of the tiles tried. */
    tiles: z.strictObject({ matched: z.number().int().min(0), total: z.number().int().min(0) }),
    /**
     * Pairs below the confidence, best first: origin `auto`, `score` = the confidence, `residualM` = how far the current
     * fit puts the pixel from its place (absent without a fit), `enabled` true (what an accepted one becomes).
     */
    pairs: z.array(gcpSchema).max(MAX_SUGGESTIONS).refine(idsAreUnique, coded('validation.duplicateId')),
});

export type GcpSuggestions = z.infer<typeof gcpSuggestionsSchema>;

/** The id a suggestion gets when it joins the pairs: its own, or with a suffix when a pair already has it. */
function freeId(id: string, taken: ReadonlySet<string>): string {
    let candidate = id;
    let index = 2;
    while (taken.has(candidate)) {
        candidate = `${id.slice(0, 36)}-${String(index)}`;
        index += 1;
    }
    return candidate;
}

/**
 * The georeferencer's Accept (`ids`) and Accept all (no `ids`): the pairs with the chosen suggestions added, enabled and
 * marked `auto`, at most `MAX_GCPS` in all. A suggestion already among the pairs (the same scan pixel) is not added
 * twice. Nothing is saved until the admin's Save sends the result to `imagery.saveGcps`.
 */
export function acceptSuggestions(gcps: readonly Gcp[], suggestions: readonly Gcp[], ids?: readonly string[]): Gcp[] {
    const chosen = ids === undefined ? suggestions : suggestions.filter((suggestion) => ids.includes(suggestion.id));
    const taken = new Set(gcps.map((gcp) => gcp.id));
    const result = [...gcps];
    for (const suggestion of chosen) {
        const duplicate = result.some((gcp) => gcp.pixel.x === suggestion.pixel.x && gcp.pixel.y === suggestion.pixel.y);
        if (!duplicate && result.length < MAX_GCPS) {
            const id = freeId(suggestion.id, taken);
            taken.add(id);
            result.push({ ...suggestion, id, enabled: true, origin: 'auto' });
        }
    }
    return result;
}

/** The suggestions still to decide: not rejected (`rejected`, the page's own list) and not already among the pairs. */
export function pendingSuggestions(suggestions: readonly Gcp[], gcps: readonly Gcp[], rejected: ReadonlySet<string>): Gcp[] {
    const placed = new Set(gcps.map((gcp) => `${String(gcp.pixel.x)},${String(gcp.pixel.y)}`));
    return suggestions.filter(
        (suggestion) => !rejected.has(suggestion.id) && !placed.has(`${String(suggestion.pixel.x)},${String(suggestion.pixel.y)}`),
    );
}

/** The least share of a footprint (or of the city, when the footprint is larger) that must lie inside the city's bounds. */
const CITY_INSIDE_MIN_SHARE = 0.5;

/** How far past the city's bounds (a share of their width and height, on every side) a footprint's centre may lie. */
const CITY_CENTRE_MARGIN = 0.25;

/** The city's area is a circle round its centre, of half the bounds' shorter side on the ground, held between these two radii (metres). */
const CITY_RADIUS_MIN_M = 3_000;
const CITY_RADIUS_MAX_M = 12_000;

/** The sphere of EPSG:3857, the radius the pipeline measures on (`hcm_pipeline.geo.EARTH_RADIUS_M`). */
const MERCATOR_RADIUS_M = 6_378_137;

/** A position in Mercator metres. */
type Metres = readonly [x: number, y: number];

function toMetres([lng, lat]: LngLat): Metres {
    return [MERCATOR_RADIUS_M * toRadians(lng), MERCATOR_RADIUS_M * Math.log(Math.tan(Math.PI / 4 + toRadians(lat) / 2))];
}

/** The latitude of a Mercator y. */
function latitudeOf(y: number): number {
    return toDegrees(2 * Math.atan(Math.exp(y / MERCATOR_RADIUS_M)) - Math.PI / 2);
}

/** Ground metres in one Mercator metre at the latitude of `y`. */
function groundScale(y: number): number {
    return Math.cos(toRadians(latitudeOf(y)));
}

/** Whether `point` lies within the city's area: `center` when given, else the middle of the bounds in Mercator metres (as `city_area`). */
function inCityArea(city: BBox, center: LngLat | undefined, point: Metres): boolean {
    const [west, south] = toMetres(city[0]);
    const [east, north] = toMetres(city[1]);
    const [cx, cy] = center === undefined ? [(west + east) / 2, (south + north) / 2] : toMetres(center);
    const scale = groundScale(cy);
    const radius = clamp((Math.min(east - west, north - south) / 2) * scale, CITY_RADIUS_MIN_M, CITY_RADIUS_MAX_M);
    return Math.hypot(point[0] - cx, point[1] - cy) * scale <= radius;
}

function areaOf(bbox: BBox): number {
    const [[west, south], [east, north]] = bbox;
    return Math.max(0, east - west) * Math.max(0, north - south);
}

function overlapOf(a: BBox, b: BBox): number {
    const west = Math.max(a[0][0], b[0][0]);
    const south = Math.max(a[0][1], b[0][1]);
    const east = Math.min(a[1][0], b[1][0]);
    const north = Math.min(a[1][1], b[1][1]);
    return east > west && north > south ? (east - west) * (north - south) : 0;
}

/** `bbox` grown by `share` of its own width and height on every side. */
function grownBy(bbox: BBox, share: number): BBox {
    const [[west, south], [east, north]] = bbox;
    const dx = (east - west) * share;
    const dy = (north - south) * share;
    return [
        [west - dx, south - dy],
        [east + dx, north + dy],
    ];
}

/**
 * True when a map placed on `footprint` lands in the city of `city`: its centre lies inside the city's bounds grown by
 * `CITY_CENTRE_MARGIN`, at least `CITY_INSIDE_MIN_SHARE` of the smaller of the two boxes is shared (a map of a
 * district lies mostly inside the city; a map of the region holds most of the city), and its centre lies within the
 * city's area, a radius of half the bounds' shorter side round `center` (the bounds' middle without one), between
 * `CITY_RADIUS_MIN_M` and `CITY_RADIUS_MAX_M`. A footprint 18 km off, however sure the matching was of its pairs,
 * does not (`docs/LESSONS.md`, the 1974 archive maps); nor does one near Buftea for Bucharest, whose bounds hold it
 * (lesson of 2026-12-06). The twin of `lands_in_city` with `CityArea` in the pipeline's `placing/city_guard.py`;
 * `pipeline/tests/contracts/city-area.json` holds the cases both sides answer alike.
 */
export function landsInCity(footprint: BBox, city: BBox, center?: LngLat): boolean {
    const middle = bboxCenter(footprint);
    if (!bboxContains(grownBy(city, CITY_CENTRE_MARGIN), middle)) {
        return false;
    }
    const smaller = Math.min(areaOf(footprint), areaOf(city));
    if (smaller !== 0 && overlapOf(footprint, city) < CITY_INSIDE_MIN_SHARE * smaller) {
        return false;
    }
    return inCityArea(city, center, toMetres(middle));
}

/** Distance from the city centre to a rejected footprint's centre, rounded for the approval warning. */
export function outsideDistanceKm(footprint: BBox, city: BBox, center?: LngLat): number | null {
    if (landsInCity(footprint, city, center)) {
        return null;
    }
    return Math.round(distanceMeters(bboxCenter(footprint), center ?? bboxCenter(city)) / 1000);
}
