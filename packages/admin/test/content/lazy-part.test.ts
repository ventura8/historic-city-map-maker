// A part of an area in a lazy chunk of its own: fetched once on its first use, a close before it arrives wins, a chunk that does
// not arrive is said and fetched again on the next use.
import { describe, expect, it, vi } from 'vitest';

import { lazyPart } from '../../src/content/lazy-part.js';

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (error: Error) => void } {
    let resolve: (value: T) => void = () => undefined;
    let reject: (error: Error) => void = () => undefined;
    const promise = new Promise<T>((yes, no) => {
        resolve = yes;
        reject = no;
    });
    return { promise, resolve, reject };
}

describe('lazyPart', () => {
    it('happyPath_thePartIsFetchedOnceOnItsFirstUseAndOpened', async () => {
        const chunk = deferred<{ readonly name: string }>();
        const load = vi.fn(() => chunk.promise);
        const notify = vi.fn();
        const part = lazyPart(load, { notify });
        const opened: string[] = [];

        expect(part.loaded()).toBeNull();
        const first = part.use();
        part.open((arrived) => opened.push(arrived.name));
        chunk.resolve({ name: 'linker' });

        await expect(first).resolves.toEqual({ name: 'linker' });
        await vi.waitFor(() => {
            expect(opened).toEqual(['linker']);
        });
        expect(part.loaded()).toEqual({ name: 'linker' });
        // Once it is here, an open runs in the same turn.
        part.open((arrived) => opened.push(`again ${arrived.name}`));
        expect(opened).toEqual(['linker', 'again linker']);
        await expect(part.use()).resolves.toEqual({ name: 'linker' });
        expect(load).toHaveBeenCalledTimes(1);
        expect(notify).not.toHaveBeenCalled();
    });

    it('badPath_aCloseBeforeThePartArrivesWinsOverTheOpen', async () => {
        const chunk = deferred<string>();
        const part = lazyPart(() => chunk.promise, { notify: vi.fn() });
        const opened: string[] = [];

        const using = part.use();
        part.open((arrived) => opened.push(arrived));
        part.closed();
        chunk.resolve('flow');

        await expect(using).resolves.toBeNull();
        expect(opened).toEqual([]);
        expect(part.loaded()).toBe('flow');
    });

    it('badPath_aChunkThatDoesNotArriveIsSaidAndFetchedAgainOnTheNextUse', async () => {
        const load = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error('chunk failed')).mockResolvedValueOnce('upload');
        const notify = vi.fn();
        const part = lazyPart(load, { notify });
        const opened: string[] = [];

        part.open((arrived) => opened.push(arrived));
        await vi.waitFor(() => {
            expect(notify).toHaveBeenCalledWith({ key: 'adminShell.page.failed' });
        });
        expect(opened).toEqual([]);
        await expect(part.use()).resolves.toBe('upload');
        expect(load).toHaveBeenCalledTimes(2);
    });
});
