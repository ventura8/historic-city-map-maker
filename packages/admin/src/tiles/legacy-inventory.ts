/**
 * The missing sheets of a layout made before `source.missingSheets` existed, read from each sheet's archive-relative name
 * (`docs/research/M20-import-local.md`): a numbered series (`Seria 10'/B1.tif`) misses the series and the sheet letters between the
 * ones it has; a grid of numbered rows (`r12-3.tif`) misses the rows between. Names in neither shape give nothing.
 */
const LETTERS = 'ABCDEFGHIKLMNOPRSTUVWXYZ';

interface NamedSheet {
    readonly name: string;
}

/** A sheet's column: a letter with 1 (`B1`) counts up from 0, a bare letter (`B`) down from -1; null when it is neither. */
function columnOf(file: string): number | null {
    const mark = /^([a-z])(1)?(?:\s|$)/i.exec(file.replace(/\.[^.]*$/, ''));
    if (mark === null) {
        return null;
    }
    const index = LETTERS.indexOf(String(mark[1]).toUpperCase());
    if (index < 0) {
        return null;
    }
    return mark[2] === undefined ? -index - 1 : index;
}

/** A series' name: negative rows are the primed ones (`Seria 10'`). */
function seriesName(row: number): string {
    const prime = row < 0 ? "'" : '';
    return `Seria ${String(Math.abs(row))}${prime}`;
}

function columnName(column: number): string {
    return column < 0 ? String(LETTERS[-column - 1]) : `${String(LETTERS[column])}1`;
}

/** The whole numbers strictly between the smallest and the largest value that are not among the values. */
function missing(values: readonly number[]): number[] {
    const sorted = [...new Set(values)].sort((a, b) => a - b);
    const gaps: number[] = [];
    sorted.forEach((value, index) => {
        for (let next = (sorted[index - 1] ?? value) + 1; next < value; next += 1) {
            gaps.push(next);
        }
    });
    return gaps;
}

function sheetNames(row: number, columns: readonly (number | null)[]): string[] {
    const known = columns.filter((column): column is number => column !== null);
    if (known.length < columns.length) {
        return [];
    }
    return missing(known).map((column) => `${seriesName(row)}/${columnName(column)}`);
}

function numberedRows(sheets: readonly NamedSheet[]): string[] {
    const rows = sheets.map((sheet) => /(?:^|\/)r?(\d{1,3})[-_ c]\d{1,3}\.[^/.]+$/i.exec(sheet.name)?.[1]);
    if (rows.includes(undefined)) {
        return [];
    }
    return missing(rows.map(Number)).map((row) => `r${String(row)}`);
}

/** A sheet's series row (negative: primed) and column, when its name is `Seria <n>['…]/<sheet>`. */
function seriesPlace(name: string): { readonly row: number; readonly column: number | null } | null {
    const found = /(?:^|\/)seria\s*(\d{1,2})('*)\/([^/]+)$/i.exec(name);
    if (found === null) {
        return null;
    }
    const sign = found[2] === '' ? 1 : -1;
    return { row: Number(found[1]) * sign, column: columnOf(String(found[3])) };
}

/** The sheets of each numbered series, by row (negative: primed). */
function seriesRows(sheets: readonly NamedSheet[]): Map<number, (number | null)[]> {
    const rows = new Map<number, (number | null)[]>();
    for (const sheet of sheets) {
        const place = seriesPlace(sheet.name);
        if (place !== null) {
            rows.set(place.row, [...(rows.get(place.row) ?? []), place.column]);
        }
    }
    return rows;
}

export function legacyInventory(sheets: readonly NamedSheet[]): string[] {
    const rows = seriesRows(sheets);
    if (rows.size === 0) {
        return numberedRows(sheets);
    }
    const series = missing([...rows.keys()]).map(seriesName);
    const inside = [...rows].sort(([a], [b]) => a - b).flatMap(([row, columns]) => sheetNames(row, columns));
    return [...series, ...inside];
}
