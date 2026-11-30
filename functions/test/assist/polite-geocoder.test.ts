/**
 * The polite geocoder (`functions/src/assist/polite-geocoder.ts`, `docs/research/M4-interfaces.md` §4.2): Nominatim's usage
 * policy for every caller at once. A repeated query is answered from the Firestore cache, the project keeps one request a
 * second (a caller waits for its turn, or is refused when the queue is longer than five seconds), a refusal (629
 * included) backs off doubling per refusal in a row and honours `Retry-After`, and a success clears the strikes. A fake
 * inner geocoder; the in-memory document store and movable clock of the fn-content fakes.
 */
import {
    FIRESTORE_PATHS,
    assistStateDocSchema,
    nominatimBackoffMinutes,
    nominatimQueryKey,
    timestampFromDate,
    timestampToDate,
} from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { createPoliteGeocoder } from '../../src/assist/polite-geocoder.js';
import { UpstreamError } from '../../src/ports/errors.js';
import type { Geocoder } from '../../src/ports/geocoder.js';
import { contentDeps } from '../publish/fakes.js';

const BUCHAREST = { lat: 44.4268, lng: 26.1025, lang: 'ro' } as const;
const PLACE = { name: 'Piața Universității', licence: 'ODbL' };
const FOUND = { bounds: { west: 25.9, south: 44.3, east: 26.3, north: 44.6 }, name: 'București' };

interface Script {
    reverse?: () => Promise<Awaited<ReturnType<Geocoder['reverse']>>>;
    search?: () => Promise<Awaited<ReturnType<Geocoder['search']>>>;
}

function world(script: Script = {}) {
    const deps = contentDeps('2026-11-28T09:00:00.000Z');
    const calls: string[] = [];
    const waits: number[] = [];
    const inner: Geocoder = {
        reverse: () => {
            calls.push('reverse');
            return (script.reverse ?? (() => Promise.resolve(PLACE)))();
        },
        search: () => {
            calls.push('search');
            return (script.search ?? (() => Promise.resolve(FOUND)))();
        },
    };
    const sleep = (ms: number) => {
        waits.push(ms);
        return Promise.resolve();
    };
    const geocoder = createPoliteGeocoder({ inner, documents: deps.documents, clock: deps.clock, log: deps.log, sleep });
    const state = () => deps.documents.get(FIRESTORE_PATHS.assistState, assistStateDocSchema);
    return { deps, calls, waits, geocoder, state };
}

const refusal = (retryAfterSeconds?: number) => () =>
    Promise.reject(
        new UpstreamError('nominatim', 'rateLimited', { status: 629, ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }) }),
    );

describe('the polite geocoder', () => {
    it('happyPath_aRepeatedQueryIsAnsweredFromTheCache', async () => {
        const { calls, geocoder } = world();

        await expect(geocoder.reverse(BUCHAREST)).resolves.toEqual(PLACE);
        await expect(geocoder.reverse(BUCHAREST)).resolves.toEqual(PLACE);
        await expect(geocoder.search({ q: '  București ', lang: 'ro' })).resolves.toEqual(FOUND);
        await expect(geocoder.search({ q: 'bucurești', lang: 'ro' })).resolves.toEqual(FOUND);

        expect(calls).toEqual(['reverse', 'search']);
    });

    it('happyPath_nothingFoundIsCachedToo', async () => {
        const { calls, geocoder } = world({ search: () => Promise.resolve(undefined) });

        await expect(geocoder.search({ q: 'Atlantis', lang: 'en' })).resolves.toBeUndefined();
        await expect(geocoder.search({ q: 'atlantis', lang: 'en' })).resolves.toBeUndefined();

        expect(calls).toEqual(['search']);
    });

    it('happyPath_aStaleCacheEntryIsAskedAgain', async () => {
        const { deps, calls, geocoder } = world();
        await geocoder.reverse(BUCHAREST);

        deps.clock.set('2027-03-01T09:00:00.000Z');
        await geocoder.reverse(BUCHAREST);

        expect(calls).toEqual(['reverse', 'reverse']);
    });

    it('happyPath_callersWaitForTheirTurnAtOneRequestASecond', async () => {
        const { waits, geocoder, state } = world();

        await geocoder.reverse(BUCHAREST);
        await geocoder.reverse({ ...BUCHAREST, lat: 44.43 });
        await geocoder.search({ q: 'Bacău', lang: 'ro' });

        expect(waits).toEqual([0, 1000, 2000]);
        const next = (await state())?.nominatimNextAt;
        expect(next === undefined ? undefined : timestampToDate(next).toISOString()).toBe('2026-11-28T09:00:03.000Z');
    });

    it('badPath_aQueueLongerThanFiveSecondsIsRefusedWithoutARequest', async () => {
        const { deps, calls, geocoder } = world();
        await deps.documents.set(FIRESTORE_PATHS.assistState, assistStateDocSchema, {
            nominatimNextAt: timestampFromDate(new Date('2026-11-28T09:00:06.000Z')),
            updatedBy: 'system:test',
            updatedAt: timestampFromDate(new Date('2026-11-28T09:00:00.000Z')),
        });

        await expect(geocoder.reverse(BUCHAREST)).rejects.toMatchObject({ failure: 'rateLimited', reason: 'QUEUE_FULL' });
        expect(calls).toEqual([]);
    });

    it('badPath_aRefusalBacksOffDoublingAndAsksNothingMeanwhile', async () => {
        const { deps, calls, geocoder, state } = world({ reverse: refusal() });

        await expect(geocoder.reverse(BUCHAREST)).rejects.toMatchObject({ failure: 'rateLimited' });
        expect(await state()).toMatchObject({
            nominatimStrikes: 1,
            nominatimCoolUntil: timestampFromDate(new Date('2026-11-28T09:10:00.000Z')),
        });
        await expect(geocoder.reverse(BUCHAREST)).rejects.toMatchObject({ reason: 'COOLING_DOWN' });
        expect(calls).toHaveLength(1);

        deps.clock.set('2026-11-28T09:10:01.000Z');
        await expect(geocoder.reverse(BUCHAREST)).rejects.toMatchObject({ failure: 'rateLimited' });
        expect(await state()).toMatchObject({
            nominatimStrikes: 2,
            nominatimCoolUntil: timestampFromDate(new Date('2026-11-28T09:30:01.000Z')),
        });
    });

    it('badPath_retryAfterLongerThanTheBackoffIsHonoured', async () => {
        const { geocoder, state } = world({ reverse: refusal(3600) });

        await expect(geocoder.reverse(BUCHAREST)).rejects.toBeInstanceOf(UpstreamError);

        expect((await state())?.nominatimCoolUntil).toEqual(timestampFromDate(new Date('2026-11-28T10:00:00.000Z')));
    });

    it('happyPath_aSuccessAfterARefusalClearsTheStrikes', async () => {
        let refuse = true;
        const { deps, geocoder, state } = world({ reverse: () => (refuse ? refusal()() : Promise.resolve(PLACE)) });
        await expect(geocoder.reverse(BUCHAREST)).rejects.toBeInstanceOf(UpstreamError);

        refuse = false;
        deps.clock.set('2026-11-28T09:11:00.000Z');
        await expect(geocoder.reverse(BUCHAREST)).resolves.toEqual(PLACE);

        expect((await state())?.nominatimStrikes).toBe(0);
    });

    it('badPath_anOutageIsNotARefusal', async () => {
        const { geocoder, state } = world({ reverse: () => Promise.reject(new UpstreamError('nominatim', 'unavailable')) });

        await expect(geocoder.reverse(BUCHAREST)).rejects.toMatchObject({ failure: 'unavailable' });

        expect((await state())?.nominatimCoolUntil).toBeUndefined();
    });
});

describe('the policy helpers', () => {
    it('happyPath_theBackoffDoublesUpToADay', () => {
        expect([1, 2, 3, 20].map(nominatimBackoffMinutes)).toEqual([10, 20, 40, 1440]);
    });

    it('happyPath_theQueryKeyIgnoresCaseSpacesAndNoise', () => {
        expect(nominatimQueryKey({ q: '  Calea   Victoriei ' }, 'ro')).toBe('ro|search|calea victoriei');
        expect(nominatimQueryKey({ lat: 44.426812345, lng: 26.1 }, 'en')).toBe('en|reverse|44.42681,26.10000');
    });
});
