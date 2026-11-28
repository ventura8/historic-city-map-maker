type Name = string | { readonly ro?: string | undefined; readonly en?: string | undefined };

interface Dated {
    readonly date?: string | undefined;
    readonly year?: number | null | undefined;
    readonly month?: number | undefined;
    readonly day?: number | undefined;
    readonly yearEnd?: number | null | undefined;
    readonly yearStart?: number | null | undefined;
    readonly label?: Name | undefined;
    readonly title?: Name | undefined;
}

function rangeYear(value: Dated): number | undefined {
    return value.yearEnd ?? value.yearStart ?? undefined;
}

function yearKey(value: Dated): string {
    const parts = [value.year ?? rangeYear(value), value.month, value.day];
    return parts
        .filter((part) => part !== undefined)
        .map((part) => String(part).padStart(2, '0'))
        .join('-');
}

function dateKey(value: Dated | number): string {
    if (typeof value === 'number') {
        return String(value);
    }
    return value.date ?? yearKey(value);
}

function nameOf(value: Dated | number): string {
    return typeof value === 'number' ? '' : nameText(value.label ?? value.title ?? '');
}

function nameText(name: Name): string {
    return typeof name === 'string' ? name : (name.ro ?? name.en ?? '');
}

/** ISO dates (including partial dates), years, then range ends. Break ties by name, including undated entries. */
export function compareNewestFirst(left: Dated | number, right: Dated | number): number {
    return dateKey(right).localeCompare(dateKey(left)) || nameOf(left).localeCompare(nameOf(right));
}
