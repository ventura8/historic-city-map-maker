/**
 * M20 §24 (`docs/research/M20-import-local.md`): an archive version's sheets, each with its own pairs. The document's shape, the
 * sheet's error in order of trust, a pixel inside its box, and the next and previous sheet.
 */
import { describe, expect, it } from 'vitest';

import {
    insideBox,
    multiSheetArchive,
    neighbourSheets,
    sheetErrorM,
    sheetIdOf,
    SHEET_ID_PATTERN,
    versionSheetDocSchema,
} from '../../src/schemas/imagery-sheets.js';
import type { Georef } from '../../src/schemas/georef.js';
import { FIRESTORE_PATHS } from '../../src/schemas/paths.js';

const AT = { seconds: 1, nanoseconds: 0 };
const BOX = { x: 100, y: 200, width: 400, height: 600 };
const SHEET = { index: 7, name: 'Atlas/pag-008.tif', box: BOX, updatedBy: 'system:imagery', updatedAt: AT };

describe('versionSheetDocSchema', () => {
    it('takes a sheet with its own pairs and an exclusion', () => {
        const georef = {
            method: 'gcps',
            transform: 'affine',
            gcps: [0, 1, 2].map((n) => ({
                id: `g${String(n)}`,
                pixel: { x: 100 + n * 10, y: 200 + n * 5 },
                geo: { lat: 44.4 + n / 100, lng: 26.1 },
                enabled: true,
                origin: 'manual',
            })),
            fitRmseM: 4,
        };
        expect(versionSheetDocSchema.safeParse({ ...SHEET, georef, excluded: true, wholeMapErrorM: 94 }).success).toBe(true);
    });

    it('refuses a box of no size and an unknown field', () => {
        expect(versionSheetDocSchema.safeParse({ ...SHEET, box: { ...BOX, width: 0 } }).success).toBe(false);
        expect(versionSheetDocSchema.safeParse({ ...SHEET, residual: 3 }).success).toBe(false);
    });
});

describe('sheet helpers', () => {
    it('recognises a multi-file archive and a single file expanded to multiple sheets', () => {
        const source = { kind: 'archive' as const, seriesId: 's-000000000001', archiveId: 'ar-0123456789abcdef', sheetCount: 1 };
        expect(multiSheetArchive({})).toBe(false);
        expect(multiSheetArchive({ source })).toBe(false);
        expect(multiSheetArchive({ source: { ...source, sheetCount: 60 } })).toBe(true);
        expect(multiSheetArchive({ source: { ...source, placedCount: 4 } })).toBe(true);
    });

    it('names a sheet by its index and places it under its version', () => {
        expect(sheetIdOf(7)).toBe('s0007');
        expect(SHEET_ID_PATTERN.test(sheetIdOf(143))).toBe(true);
        expect(FIRESTORE_PATHS.versionSheet('bucharest', 'v1', 's0007')).toBe('cities/bucharest/layerVersions/v1/sheets/s0007');
        expect(FIRESTORE_PATHS.versionSheets('bucharest', 'v1')).toBe('cities/bucharest/layerVersions/v1/sheets');
    });

    it('reads the checkpoint figure first, then the fit, then the whole map, else nothing', () => {
        const fitted: Georef = { method: 'gcps', transform: 'affine', gcps: [], fitRmseM: 6 };
        expect(sheetErrorM({ georef: { ...fitted, checkpointRmseM: 9 }, wholeMapErrorM: 94 })).toBe(9);
        expect(sheetErrorM({ georef: fitted, wholeMapErrorM: 94 })).toBe(6);
        expect(sheetErrorM({ wholeMapErrorM: 94 })).toBe(94);
        expect(sheetErrorM({})).toBeUndefined();
    });

    it('knows a pixel inside the box from one outside it', () => {
        expect(insideBox(BOX, { x: 100, y: 800 })).toBe(true);
        expect(insideBox(BOX, { x: 99, y: 300 })).toBe(false);
        expect(insideBox(BOX, { x: 300, y: 801 })).toBe(false);
    });

    it('finds the next and the previous sheet, none past either end or for an unknown sheet', () => {
        const ids = ['s0000', 's0001', 's0002'];
        expect(neighbourSheets(ids, 's0001')).toEqual({ previous: 's0000', next: 's0002' });
        expect(neighbourSheets(ids, 's0000')).toEqual({ next: 's0001' });
        expect(neighbourSheets(ids, 's0002')).toEqual({ previous: 's0001' });
        expect(neighbourSheets(ids, 's0009')).toEqual({});
    });
});
