/**
 * M20 §24 (`docs/research/M20-import-local.md`): the sheets of a series parked for points, listed by the server from its parts record
 * (`rasters/C/L/V/parts.json`, written by `pipeline/src/hcm_pipeline/placing/fullres.py`): each part's box on the version's scan, its
 * original's name, its index. A parked series has no render to list them, so `imagery.applySheets` lists them here first.
 */
import {
    RASTER_PATHS,
    SHEETS_MAX,
    layoutFileSchema,
    partsRecordSchema,
    sheetIdOf,
    validate,
    type LayerVersionDoc,
    type PartsRecord,
    type SheetBox,
} from '@hcm/shared';

import { ApiError } from '../api/api-error.js';

type RecordedPart = PartsRecord['parts'][number];
type Point = readonly [number, number];

/** One sheet as listed: its id, index, name and box. */
export interface ListedSheet {
    readonly id: string;
    readonly index: number;
    readonly name: string;
    readonly box: SheetBox;
}

function json(bytes: Uint8Array): unknown {
    try {
        return JSON.parse(new TextDecoder().decode(bytes));
    } catch {
        return undefined;
    }
}

/** The record, else `apiError.imagery.notSeries` (none that can be read). */
export function parseParts(bytes: Uint8Array): PartsRecord {
    const result = validate(partsRecordSchema, json(bytes));
    if (!result.ok) {
        throw new ApiError('apiError.imagery.notSeries');
    }
    return result.value;
}

function applied(matrix: RecordedPart['matrix'], x: number, y: number): Point {
    const [a, b, c] = matrix;
    const w = c[0] * x + c[1] * y + c[2] || 1;
    return [(a[0] * x + a[1] * y + a[2]) / w, (b[0] * x + b[1] * y + b[2]) / w];
}

/** The part's corners on the canvas: its clip when the canvas cut it, else its box carried by its matrix. */
function corners(part: RecordedPart): Point[] {
    if (part.clip !== undefined && part.clip.length >= 3) {
        return part.clip;
    }
    const [left, top, right, bottom] = part.box;
    return [
        applied(part.matrix, left, top),
        applied(part.matrix, right, top),
        applied(part.matrix, right, bottom),
        applied(part.matrix, left, bottom),
    ];
}

function within(value: number, limit: number): number {
    return Math.min(limit, Math.max(0, value));
}

/** The part's box on a scan of `scan` pixels (the record's canvas scaled to it), inside the scan. */
export function boxOn(
    part: RecordedPart,
    canvas: PartsRecord['size'],
    scan: { readonly width: number; readonly height: number },
): SheetBox {
    const points = corners(part);
    const xs = points.map(([x]) => within((x * scan.width) / canvas[0], scan.width));
    const ys = points.map(([, y]) => within((y * scan.height) / canvas[1], scan.height));
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, width: Math.max(1, Math.max(...xs) - x), height: Math.max(1, Math.max(...ys) - y) };
}

function nameOf(path: string): string {
    return path.slice(path.lastIndexOf('/') + 1).slice(0, 200);
}

/** Every part of the record as a sheet of the version's scan. */
export function sheetsOf(bytes: Uint8Array, scan: NonNullable<LayerVersionDoc['scan']>): ListedSheet[] {
    const { size, parts } = parseParts(bytes);
    return parts.map((part, index) => ({ id: sheetIdOf(index), index, name: nameOf(part.path), box: boxOn(part, size, scan) }));
}

/** Older local workers kept the originals' transforms on disk and uploaded the oriented sheets' layout. */
export function layoutSheets(bytes: Uint8Array, scan: NonNullable<LayerVersionDoc['scan']>): ListedSheet[] {
    const result = validate(layoutFileSchema, json(bytes));
    if (!result.ok) {
        throw new ApiError('apiError.imagery.notSeries');
    }
    const layout = result.value;
    const placed = layout.sheets.filter((sheet) => sheet.out === undefined);
    if (placed.length === 0 || placed.length > SHEETS_MAX) {
        throw new ApiError('apiError.imagery.notSeries');
    }
    return placed.map((sheet, index) => {
        const [a, b, c, d, e, f] = sheet.matrix;
        const part: RecordedPart = {
            path: sheet.name,
            box: [0, 0, sheet.width, sheet.height],
            matrix: [
                [a, b, c],
                [d, e, f],
                [0, 0, 1],
            ],
        };
        return { id: sheetIdOf(index), index, name: nameOf(sheet.name), box: boxOn(part, [layout.width, layout.height], scan) };
    });
}

/** Where the version's parts record is kept. */
export function partsPath(cityId: string, version: LayerVersionDoc, versionId: string): string {
    return RASTER_PATHS.version(cityId, version.layerId, versionId, 'parts.json');
}
