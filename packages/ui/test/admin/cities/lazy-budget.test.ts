/**
 * The Settings lazy card wrapper (`packages/ui/src/admin/cities/lazy-budget.ts`): Loading until the chunk is in,
 * then the card; a failed fetch with Try again that retries and renders once recovered; and `lazyBudgetCard` with its
 * default chunk loader.
 */
import { html, render } from 'lit';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import type { BudgetSectionPort } from '../../../src/admin/cities/budget-port.js';
import { BUDGET_CARD_CHUNK, lazyBudgetCard, lazyCard } from '../../../src/admin/cities/lazy-budget.js';
import { chunkLoader, type ChunkLoader } from '../../../src/admin/imagery/orders/lazy-card.js';
import { cleanup, deep, deepAll, deepText, defineAll, updated } from '../shell/fake-app.js';

interface Deferred<T> {
    readonly promise: Promise<T>;
    readonly resolve: (value: T) => void;
    readonly reject: (error: unknown) => void;
}

function deferred<T>(): Deferred<T> {
    let resolve: (value: T) => void = () => undefined;
    let reject: (error: unknown) => void = () => undefined;
    const promise = new Promise<T>((done, fail) => {
        resolve = done;
        reject = fail;
    });
    return { promise, resolve, reject };
}

function scriptedChunk<T>(): { readonly chunk: ChunkLoader<T>; readonly fetches: Deferred<T>[] } {
    const fetches: Deferred<T>[] = [];
    const chunk = chunkLoader(() => {
        const next = deferred<T>();
        fetches.push(next);
        return next.promise;
    });
    return { chunk, fetches };
}

function flush(): Promise<void> {
    return new Promise((resolve) => {
        setTimeout(resolve, 0);
    });
}

function readySection(): BudgetSectionPort {
    return {
        status: 'ready',
        failure: null,
        owner: true,
        limits: { computeUnitsPerMonth: 8, rasterJobsPerDay: 3, aiRequestsPerMonth: 100, geocodeCellsPerDay: 100, exportsPerDay: 2 },
        draft: {},
        used: {},
        saving: false,
        error: null,
    };
}

describe('lazyCard and lazyBudgetCard', () => {
    beforeAll(defineAll);
    afterEach(cleanup);

    it('happyPath_loadingUntilTheChunkResolves_thenRendersTheCard', async () => {
        const { chunk, fetches } = scriptedChunk<{ readonly label: string }>();
        const root = document.createElement('div');
        document.body.append(root);
        let refreshes = 0;
        const draw = (): void => {
            render(
                lazyCard(
                    {
                        locale: 'en',
                        refresh: () => {
                            refreshes += 1;
                            draw();
                        },
                    },
                    chunk,
                    'Section heading',
                    (loaded) => html`<p data-loaded-card>${loaded.label}</p>`,
                ),
                root,
            );
        };

        draw();
        expect(deep(root, 'h2[data-detail-heading]').textContent).toBe('Section heading');
        expect(deepAll(root, 'hcm-loading-indicator')).toHaveLength(1);
        expect(fetches).toHaveLength(1);

        fetches[0]?.resolve({ label: 'Loaded content' });
        await flush();

        expect(refreshes).toBe(1);
        expect(deep(root, '[data-loaded-card]').textContent).toBe('Loaded content');
    });

    it('badPath_failedFetchShowsErrorAndTryAgainRecovers', async () => {
        const { chunk, fetches } = scriptedChunk<{ readonly label: string }>();
        const root = document.createElement('div');
        document.body.append(root);
        let refreshes = 0;
        const draw = (): void => {
            render(
                lazyCard(
                    {
                        locale: 'en',
                        refresh: () => {
                            refreshes += 1;
                            draw();
                        },
                    },
                    chunk,
                    'Section heading',
                    (loaded) => html`<p data-loaded-card>${loaded.label}</p>`,
                ),
                root,
            );
        };

        draw();
        fetches[0]?.reject(new Error('offline'));
        await flush();

        expect(deep(root, 'h2[data-detail-heading]').textContent).toBe('Section heading');
        expect(deepAll(root, '[role="alert"]')).toHaveLength(1);

        const retry = deep(root, 'hcm-button');
        await updated(retry);
        deep(retry, 'button').click();
        expect(fetches).toHaveLength(2);
        expect(deepAll(root, 'hcm-loading-indicator')).toHaveLength(1);

        fetches[1]?.resolve({ label: 'Recovered content' });
        await flush();

        expect(refreshes).toBeGreaterThanOrEqual(3);
        expect(deep(root, '[data-loaded-card]').textContent).toBe('Recovered content');
    });

    it('happyPath_lazyBudgetCardUsesItsDefaultChunkLoader', async () => {
        const root = document.createElement('div');
        document.body.append(root);
        const context = { locale: 'en' as const, view: readySection(), intents: null, readOnly: false, refresh: () => undefined };

        await BUDGET_CARD_CHUNK.load();
        render(lazyBudgetCard(context), root);

        expect(deepText(root)).toContain('Mapbox compute units a month');
        expect(deepAll(root, '[data-city-budget] input')).toHaveLength(5);
    });
});
