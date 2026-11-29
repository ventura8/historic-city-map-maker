/** Today's places (`today-search.ts`): one lookup at a time, 300 ms after the last keystroke; a cancelled one says nothing. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TodaySearch, type TodayGeocoder, type TodayPlace } from '../../src/viewer/today-search.js';

const QUERY = {
    query: 'piata',
    bounds: [
        [25.9, 44.3],
        [26.3, 44.6],
    ],
    locale: 'en',
    token: 'pk.test-today',
} as const;
const PLACE: TodayPlace = { id: 'p1', title: 'Piața Romană', subtitle: 'Bucharest', center: [26.09, 44.44] };

describe('TodaySearch', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('happyPath_theLookupRunsAfter300msAndItsPlacesArrive', async () => {
        const search = vi.fn<TodayGeocoder['search']>().mockResolvedValue([PLACE]);
        const finish = vi.fn();
        new TodaySearch().schedule({ search }, QUERY, finish);

        await vi.advanceTimersByTimeAsync(299);
        expect(search).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);

        expect(search).toHaveBeenCalledWith(expect.objectContaining({ query: 'piata', token: 'pk.test-today' }));
        expect(finish).toHaveBeenCalledWith([PLACE], false);
    });

    it('badPath_aFailedLookupReportsNoPlacesAndTheFailure', async () => {
        const finish = vi.fn();
        new TodaySearch().schedule({ search: () => Promise.reject(new Error('offline')) }, QUERY, finish);

        await vi.advanceTimersByTimeAsync(300);

        expect(finish).toHaveBeenCalledWith([], true);
    });

    it('badPath_aLookupCancelledWhileInFlightSaysNothing', async () => {
        const pending: { resolve: (places: readonly TodayPlace[]) => void } = { resolve: () => undefined };
        const search = vi.fn<TodayGeocoder['search']>(
            () =>
                new Promise((resolve) => {
                    pending.resolve = resolve;
                }),
        );
        const finish = vi.fn();
        const lookup = new TodaySearch();
        lookup.schedule({ search }, QUERY, finish);
        await vi.advanceTimersByTimeAsync(300);

        lookup.cancel();
        pending.resolve([PLACE]);
        await vi.advanceTimersByTimeAsync(0);

        expect(search.mock.calls[0]?.[0].signal.aborted).toBe(true);
        expect(finish).not.toHaveBeenCalled();
    });
});
