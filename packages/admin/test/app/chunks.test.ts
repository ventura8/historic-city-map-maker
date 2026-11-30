import { describe, expect, it } from 'vitest';

import { chunksLoaded, lazyChunk } from '../../src/app/chunks.js';

describe('the lazy chunks', () => {
    it('happyPath_waitsForAChunkAndOneItsLoadingFetchedMeanwhile', async () => {
        const order: string[] = [];
        void lazyChunk(async () => {
            await Promise.resolve();
            void lazyChunk(async () => {
                await Promise.resolve();
                order.push('second');
            });
            order.push('first');
        });

        await chunksLoaded();

        expect(order).toEqual(['first', 'second']);
    });

    it('badPath_aChunkThatFailsIsStillSettledAndItsFailureReachesTheCaller', async () => {
        const failed = lazyChunk(() => Promise.reject(new Error('offline')));

        await chunksLoaded();

        await expect(failed).rejects.toThrow('offline');
        await expect(chunksLoaded()).resolves.toBeUndefined();
    });
});
