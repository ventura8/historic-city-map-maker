/**
 * Drawing by clicks (docs/research/M2c-interfaces.md §4.4, §4.6), shared by both `MapDrawPort`s: the click tools on
 * `MapPort` (`click-draw-adapter.ts`) and the Terra Draw tools (`terra-draw-adapter.ts`), which draw a new shape the same
 * way and leave dragging to Terra Draw's select mode (DECISIONS-for-review.md §34g).
 *
 * - a point is one click; a rectangle two corners; both are then finished (the port switches to `select`);
 * - a line exists from its second click, an area from its third; every further click adds a vertex at the end, until the
 *   editor picks another tool, so Save works at any time and the input budget holds (n clicks for n vertices).
 */
import type { Geometry } from '@hcm/shared';

import type { DrawMode, DrawnFeature, DrawOptions, DrawRefusal, DrawShape } from './draw-port.js';
import { checkGeometry } from './rules.js';

export type Position = [number, number];

/** The positions a line or an area goes on from: a polygon's outer ring without its closing position. */
export function drawnPositions(geometry: Geometry): Position[] {
    switch (geometry.type) {
        case 'Point':
            return [geometry.coordinates];
        case 'LineString':
            return [...geometry.coordinates];
        case 'Polygon':
            // Return outer ring excluding the closing vertex to avoid duplicates in sketch logic.
            return (geometry.coordinates[0] ?? []).slice(0, -1);
        default:
            // Should not happen for valid GeoJSON used here, but safe fallback.
            return [];
    }
}

/** The rectangle between two corners, as a closed ring (south-west first, counter-clockwise). */
function rectangle([first, second]: readonly [Position, Position]): Geometry {
    const [west, east] = [Math.min(first[0], second[0]), Math.max(first[0], second[0])];
    const [south, north] = [Math.min(first[1], second[1]), Math.max(first[1], second[1])];
    return {
        type: 'Polygon',
        coordinates: [
            [
                [west, south],
                [east, south],
                [east, north],
                [west, north],
                [west, south],
            ],
        ],
    };
}

/** The shape `positions` make once there are enough of them; null before. */
export function shapeGeometry(shape: DrawShape, positions: readonly Position[]): Geometry | null {
    const [first] = positions;
    if (first === undefined) {
        return null;
    }

    if (shape === 'point') {
        return { type: 'Point', coordinates: first };
    }

    const [second] = positions.slice(1);
    if (second === undefined) {
        return null;
    }

    // We have at least 2 points.
    if (shape === 'linestring') {
        return { type: 'LineString', coordinates: [...positions] };
    }

    if (shape === 'rectangle') {
        return rectangle([first, second]);
    }

    // For polygons, we need at least 3 points to form a valid area.
    if (positions.length < 3) {
        return null;
    }

    // Close the polygon by appending the first point to the end.
    return { type: 'Polygon', coordinates: [[...positions, first]] };
}

function shapeOfAtLeastTwo(shape: DrawShape, positions: readonly Position[], corners: readonly [Position, Position]): Geometry | null {
    if (shape === 'linestring') {
        return { type: 'LineString', coordinates: [...positions] };
    }
    if (shape === 'rectangle') {
        return rectangle(corners);
    }
    // This function is kept for backward compatibility or specific internal usage if needed,
    // but shapeGeometry now handles the logic cleanly.
    return positions.length < 3 ? null : { type: 'Polygon', coordinates: [[...positions, corners[0]]] };
}

/** The shape a drawing mode adds; null for `static` and `select`. */
export function shapeOfMode(mode: DrawMode): DrawShape | null {
    return mode.startsWith('draw-') ? (mode.slice('draw-'.length) as DrawShape) : null;
}

/** A shape that a click finishes (a point, a rectangle); lines and areas go on. */
function finishesAtOnce(shape: DrawShape): boolean {
    return shape === 'point' || shape === 'rectangle';
}

/** What a click while drawing `shape` under `id` lands. */
export type Growth =
    /** Not a shape yet (a line's first click, an area's first two): the positions so far. */
    | { readonly kind: 'sketch'; readonly positions: readonly Position[] }
    /** The shape with the click added; `finished` for a point and a rectangle. */
    | { readonly kind: 'shape'; readonly feature: DrawnFeature & { readonly shape: DrawShape }; readonly finished: boolean }
    /** The click would break a limit: nothing changes. */
    | { readonly kind: 'refused'; readonly refusal: DrawRefusal };

/** Where a click while drawing `shape` under `id` lands. */
export interface GrowthInput {
    readonly id: string;
    readonly shape: DrawShape;
    /** The shape drawn so far under `id`, if any. */
    readonly drawn: DrawnFeature | undefined;
    /** The positions of a shape that is not one yet. */
    readonly sketch: readonly Position[];
    readonly position: Position;
    readonly options: DrawOptions;
}

/**
 * Computes the result of a click during drawing.
 *
 * Logic flow:
 * 1. Determine the starting positions (sketch or existing shape coordinates).
 * 2. Add the new click position to form a candidate geometry.
 * 3. If not enough points exist, return 'sketch'.
 * 4. If enough points exist, construct the geometry.
 * 5. Check geometry against options; if invalid, return 'refused'.
 * 6. Otherwise, return 'shape' with the new feature and finished status.
 */
export function growByClick(input: GrowthInput): Growth {
    const { id, shape, drawn, position, options } = input;

    // Determine the base positions to append the new click to.
    // If it's a "finish-at-once" shape (point/rectangle) or no existing shape, start from sketch.
    const startPositions = finishesAtOnce(shape) || drawn === undefined ? input.sketch : drawnPositions(drawn.geometry);

    const positions = [...startPositions, position];

    // Attempt to construct the geometry with the new point.
    const geometry = shapeGeometry(shape, positions);

    if (geometry === null) {
        // Not enough points yet to form a valid shape.
        return { kind: 'sketch', positions };
    }

    // Geometry is valid structurally; check against rules/options.
    const refusal = checkGeometry(geometry, options);

    if (refusal !== null) {
        return { kind: 'refused', refusal };
    }

    // Success: create the feature.
    return {
        kind: 'shape',
        feature: { id, geometry, shape },
        finished: finishesAtOnce(shape),
    };
}

/** The sketch as a geometry to show (one position as a point, more as a line); null without one. */
export function sketchGeometry(sketch: readonly Position[]): Geometry | null {
    const [first] = sketch;
    if (first === undefined) {
        return null;
    }
    return sketch.length === 1 ? { type: 'Point', coordinates: first } : { type: 'LineString', coordinates: [...sketch] };
}
