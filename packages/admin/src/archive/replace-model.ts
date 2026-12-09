/**
 * M20 §23's pasted rows (`docs/research/M20-import-local.md` §23): one line per layer, `layerId<TAB>path[<TAB>machine]`, read into
 * `imagery.queueLocalReplace`'s items; a blank line or one starting with `#` is skipped. Any other line that does not parse is named by
 * its number, and nothing is queued until every line does (the server checks the layers; the computer checks the paths).
 */
import { LOCAL_IMPORT_MAX_WAITING, isId, localImportMachineSchema, localImportPathSchema, type LocalImportDoc } from '@hcm/shared';

interface ReplaceItem {
    readonly layerId: string;
    readonly path: string;
    readonly machine?: string;
}

/** The rows as items, or the numbers (from 1) of the lines that do not parse, or `tooMany` past the per-city cap. */
export type ParsedRows =
    | { readonly items: readonly ReplaceItem[] }
    | { readonly badLines: readonly number[] }
    | { readonly tooMany: number }
    | { readonly empty: true };

/** A computer's name as typed: none (absent or empty), a valid one, or null for one that is not a name. */
function machineOf(typed: string | undefined): { readonly machine?: string } | null {
    if (typed === undefined || typed === '') {
        return {};
    }
    return localImportMachineSchema.safeParse(typed).success ? { machine: typed } : null;
}

/** The parts of a line, checked: a layer id, a path, and a computer's name or none. */
function checked(layerId: string, path: string, typed: string | undefined): ReplaceItem | null {
    const machine = machineOf(typed);
    return isId(layerId) && localImportPathSchema.safeParse(path).success && machine !== null ? { layerId, path, ...machine } : null;
}

/** The row's own computer name, else the one chosen for rows without it. */
function rowMachine(typed: string | undefined, computer: string | undefined): string | undefined {
    return typed === undefined || typed === '' ? computer : typed;
}

function itemOf(line: string, computer?: string): ReplaceItem | null {
    const parts = line.split('\t').map((part) => part.trim());
    if (parts.length > 3) {
        return null;
    }
    const [layerId = '', path = '', typed] = parts;
    return checked(layerId, path, rowMachine(typed, computer));
}

const SKIPPED = /^\s*(#.*)?$/;

/** The pasted text read line by line. */
export function parseRows(text: string, computer?: string): ParsedRows {
    const lines = text
        .split(/\r?\n/)
        .map((line, index) => ({ line, number: index + 1 }))
        .filter(({ line }) => !SKIPPED.test(line));
    const parsed = lines.map(({ line, number }) => ({ number, item: itemOf(line, computer) }));
    const badLines = parsed.filter(({ item }) => item === null).map(({ number }) => number);
    if (badLines.length > 0) {
        return { badLines };
    }
    const items = parsed.flatMap(({ item }) => (item === null ? [] : [item]));
    if (items.length > LOCAL_IMPORT_MAX_WAITING) {
        return { tooMany: items.length };
    }
    return items.length === 0 ? { empty: true } : { items };
}

/** One queued replacement as the card lists it, newest first. */
export interface ReplaceRow {
    readonly addsSheets?: boolean;
    readonly id: string;
    readonly layerId: string;
    readonly path: string;
    readonly machine: string | null;
    readonly state: LocalImportDoc['state'];
    readonly reason: NonNullable<LocalImportDoc['reason']> | null;
    /** The version waiting for approval (its page: `#/imagery/version/<id>`). */
    readonly versionId: string | null;
}

export function replaceRowOf(doc: { readonly id: string; readonly data: LocalImportDoc }): ReplaceRow {
    const { data } = doc;
    return {
        id: doc.id,
        ...(data.originals ? { addsSheets: true } : {}),
        layerId: data.layerId,
        path: data.path,
        machine: data.machine ?? null,
        state: data.state,
        reason: data.reason ?? null,
        versionId: data.jobId ?? null,
    };
}
