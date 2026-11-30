/**
 * The lazy chunks a store fetches without waiting for them (Home's Visitors card, the georeferencer's extras): each
 * `import()` goes through `lazyChunk`, so whoever must know that nothing is still loading (a test before its file ends,
 * with the admin's shared module graph: `docs/LESSONS.md`) awaits `chunksLoaded()`.
 */
const pending = new Set<Promise<unknown>>();

/** Fetches a chunk and remembers it until it has loaded or failed; the caller gets the fetch itself. */
export function lazyChunk<T>(load: () => Promise<T>): Promise<T> {
    const chunk = load();
    pending.add(chunk);
    const done = (): void => {
        pending.delete(chunk);
    };
    void chunk.then(done, done);
    return chunk;
}

/** Resolves once every chunk fetched through `lazyChunk` (also those fetched meanwhile) has loaded or failed. */
export async function chunksLoaded(): Promise<void> {
    while (pending.size > 0) {
        await Promise.allSettled([...pending]);
    }
}
