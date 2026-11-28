/**
 * The list filters' matcher (owner, 2026-11-28): a query matches a row when every word of it is found in one of the
 * row's texts, ignoring case and diacritics (NFD with the combining marks removed), so "bucuresti" finds "București"
 * and "1982" finds a layer of that year.
 */

const MARKS = /\p{M}/gu;

/** A row's searchable value: a text, a number, or a field the row lacks. */
export type FilterField = string | number | null | undefined;

/** A text folded for matching: decomposed, without its combining marks, lower case, trimmed. */
export function foldText(text: string): string {
    return text.normalize('NFD').replaceAll(MARKS, '').toLowerCase().trim();
}

/** The query's words, folded (none for a blank query). */
export function queryWords(query: string): readonly string[] {
    return foldText(query)
        .split(/\s+/u)
        .filter((word) => word !== '');
}

/** A row's searchable values (texts, numbers, missing fields) as one folded haystack. */
function haystack(fields: readonly FilterField[]): string {
    return fields
        .filter((field) => field !== null && field !== undefined)
        .map((field) => foldText(String(field)))
        .join('\n');
}

/** True when every word of the query appears in the fields (a blank query matches every row). */
export function matchesQuery(query: string, fields: readonly FilterField[]): boolean {
    const words = queryWords(query);
    if (words.length === 0) {
        return true;
    }
    const text = haystack(fields);
    return words.every((word) => text.includes(word));
}

/** The items whose fields match the query, in their order. */
export function filterByQuery<T>(items: readonly T[], query: string, fields: (item: T) => readonly FilterField[]): T[] {
    if (queryWords(query).length === 0) {
        return [...items];
    }
    return items.filter((item) => matchesQuery(query, fields(item)));
}
