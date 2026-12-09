/**
 * M20 §24 (`docs/research/M20-import-local.md`): the callables of per-sheet georeferencing (`functions/src/imagery/sheets.ts`). A city
 * editor saves one sheet's pairs, excludes or brings back a sheet, and renders the series with each sheet's own transform.
 */
import { z } from 'zod';

import { enabledGcps, GEOREF_TRANSFORMS, gcpSchema, MAX_GCPS, MIN_GCPS } from '../schemas/georef.js';
import { SHEET_ID_PATTERN } from '../schemas/imagery-sheets.js';
import { cityIdSchema } from '../schemas/paths.js';
import { coded, idSchema } from '../schemas/primitives.js';

const sheetFields = { cityId: cityIdSchema, versionId: idSchema, sheetId: z.string().regex(SHEET_ID_PATTERN) };

/** `imagery.saveSheetGcps`: one sheet's pairs, every one inside its box, refitted on the server; nothing is rendered yet. */
export const imagerySaveSheetGcpsRequestSchema = z
    .strictObject({ ...sheetFields, transform: z.enum(GEOREF_TRANSFORMS), gcps: z.array(gcpSchema).max(MAX_GCPS) })
    .refine((request) => enabledGcps(request.gcps) >= MIN_GCPS[request.transform], coded('validation.tooSmall', ['gcps']));

/** The sheet's fit as saved: the error the map colours it by. */
export const imagerySaveSheetGcpsResponseSchema = z.strictObject({
    sheetId: z.string().regex(SHEET_ID_PATTERN),
    fitRmseM: z.number().min(0),
    checkpointRmseM: z.number().min(0).optional(),
});

/** `imagery.excludeSheet`: a sheet left out of the mosaic, or brought back. */
export const imageryExcludeSheetRequestSchema = z.strictObject({ ...sheetFields, excluded: z.boolean() });
export const imageryExcludeSheetResponseSchema = z.strictObject({ sheetId: z.string().regex(SHEET_ID_PATTERN), excluded: z.boolean() });

/**
 * `imagery.applySheets`: a new rendition of an archive composite on the map or waiting for approval, each sheet warped through its
 * own pairs (`params.sheetsFrom`), the excluded ones left out; a version with no sheet documents yet gets them from this render. A
 * series parked for points lists its sheets from its parts record on the first call, and resumes with its sheets' pairs after.
 */
export const imageryApplySheetsRequestSchema = z.strictObject({
    cityId: cityIdSchema,
    versionId: idSchema,
    listOnly: z.boolean().optional(),
});
export const imageryApplySheetsResponseSchema = z.strictObject({
    jobId: idSchema,
    versionId: idSchema,
    /** A series parked for points listed its sheets from its parts record (how many); nothing was rendered yet. */
    listed: z.number().int().min(0).optional(),
});
