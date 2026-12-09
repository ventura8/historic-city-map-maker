/**
 * M20 §24 (`docs/research/M20-import-local.md`): per-sheet georeferencing of an archive series. A series whose sheets do not fit
 * one transform (the 1969 atlas: 144 sheets, best whole-map fit 94 m against the 40 m of a hand-drawn plan) gives each sheet its own
 * pairs and fit. A sheet is a box of the version's own scan (the stitched picture the georeferencer shows), so its pairs are scan
 * pixels inside that box, and the warp renders each sheet's original through its own transform (`placing/fullres.py`).
 *
 * `cities/{city}/layerVersions/{version}/sheets/{sheet}`: written by the imagery functions and the pipeline only; admins read them.
 */
import { z } from 'zod';

import { timestampSchema, uidSchema } from './firestore-common.js';
import { georefSchema } from './georef.js';
import type { LayerVersionDoc } from './imagery.js';
import { plainText } from './primitives.js';

/** A sheet's id: `s` and its index in the series' parts record, four digits (`s0007`). */
export const SHEET_ID_PATTERN = /^s\d{4}$/;

/** At most this many sheets per version: what one `worker.step` list returns (a larger series keeps one transform). */
export const SHEETS_MAX = 1000;

function joinedSheets(help: LayerVersionDoc['help']): number {
    return help?.stitched?.joined ?? 0;
}

/** Whether the imported archive contains several sheets, including a replacement or a later rendition. */
export function multiSheetArchive(version: Pick<LayerVersionDoc, 'source' | 'help'>): boolean {
    const source = version.source;
    if (source?.kind !== 'archive') {
        return false;
    }
    // A single PDF can expand to several joined sheets.
    return Math.max(source.sheetCount, source.placedCount ?? 0, joinedSheets(version.help)) > 1;
}

/** The sheet's id from its index in the parts record. */
export function sheetIdOf(index: number): string {
    return `s${String(index).padStart(4, '0')}`;
}

/** A box of the version's scan, in its pixels. */
export const sheetBoxSchema = z.strictObject({
    x: z.number().min(0),
    y: z.number().min(0),
    width: z.number().positive(),
    height: z.number().positive(),
});

export type SheetBox = z.infer<typeof sheetBoxSchema>;

/** `cities/{city}/layerVersions/{version}/sheets/{sheet}`. */
export const versionSheetDocSchema = z.strictObject({
    index: z
        .number()
        .int()
        .min(0)
        .max(SHEETS_MAX - 1),
    /** The sheet's file name in the archive, as the scan report shows it. */
    name: plainText(200),
    box: sheetBoxSchema,
    /** The sheet's own pairs and fit; absent, the sheet is rendered through the version's whole-map transform. */
    georef: georefSchema.optional(),
    /** Metres between where the whole-map transform puts this sheet's pairs and where they are (the pipeline's figure). */
    wholeMapErrorM: z.number().min(0).optional(),
    /** Left out of the mosaic by the admin's Exclude sheet. */
    excluded: z.boolean().optional(),
    updatedBy: uidSchema,
    updatedAt: timestampSchema,
});

export type VersionSheetDoc = z.infer<typeof versionSheetDocSchema>;

/** A sheet's error: its own fit's checkpoint figure, else its fit's, else the whole map's over it; undefined when none is known. */
export function sheetErrorM(sheet: Pick<VersionSheetDoc, 'georef' | 'wholeMapErrorM'>): number | undefined {
    return sheet.georef?.checkpointRmseM ?? sheet.georef?.fitRmseM ?? sheet.wholeMapErrorM;
}

/** Whether a scan pixel lies inside the box. */
export function insideBox(box: SheetBox, pixel: { readonly x: number; readonly y: number }): boolean {
    return pixel.x >= box.x && pixel.y >= box.y && pixel.x <= box.x + box.width && pixel.y <= box.y + box.height;
}

/** The next and previous sheet ids among the ids in index order (`undefined` at either end). */
export function neighbourSheets(ids: readonly string[], current: string): { previous?: string; next?: string } {
    const at = ids.indexOf(current);
    const previous = at > 0 ? ids[at - 1] : undefined;
    const next = at >= 0 ? ids[at + 1] : undefined;
    return { ...(previous === undefined ? {} : { previous }), ...(next === undefined ? {} : { next }) };
}

const finite = z.number();
const pointSchema = z.tuple([finite, finite]);

/**
 * A series' parts record (`rasters/C/L/V/parts.json`, `pipeline/src/hcm_pipeline/placing/fullres.py`): the canvas's size and each part's
 * original, its box of the original, its 3x3 to canvas pixels and, when the canvas cut it, the canvas polygon it was pasted into.
 */
export const partsRecordSchema = z.object({
    size: z.tuple([finite.positive(), finite.positive()]),
    parts: z
        .array(
            z.object({
                path: z.string().min(1).max(1000),
                box: z.tuple([finite, finite, finite, finite]),
                matrix: z.tuple([z.tuple([finite, finite, finite]), z.tuple([finite, finite, finite]), z.tuple([finite, finite, finite])]),
                clip: z.array(pointSchema).optional(),
            }),
        )
        .min(1)
        .max(SHEETS_MAX),
});

export type PartsRecord = z.infer<typeof partsRecordSchema>;
