/**
 * Nominatim's usage policy for every caller at once (`docs/research/M4-interfaces.md` §4.2; LESSONS: the 629 refusals of
 * November 2026): the `assist-geocode` queue, `cities.locate` and the country lookup of `ops.tick` all reach Nominatim only
 * through this geocoder. It answers a repeated query from Firestore (`ops/assist/nominatimCache`, keyed by the sha256 of
 * `nominatimQueryKey`), keeps the whole project at one request a second (`ops/assist.nominatimNextAt`, reserved in a
 * transaction, so instances and functions share it), asks nothing while a refusal's cool-down holds, and lengthens that
 * cool-down after refusals in a row (`nominatimBackoffMinutes`). A caller whose turn is more than `NOMINATIM_MAX_WAIT_MS`
 * away is answered as refused, without a request.
 */
import { createHash } from 'node:crypto';

import {
    FIRESTORE_PATHS,
    GEOCODE_CACHE_DAYS,
    NOMINATIM_MAX_WAIT_MS,
    NOMINATIM_MIN_INTERVAL_MS,
    assistStateDocSchema,
    nominatimBackoffMinutes,
    nominatimCacheDocSchema,
    nominatimQueryKey,
    systemWriter,
    timestampFromDate,
    timestampToDate,
    type Logger,
} from '@hcm/shared';

import type { Clock } from '../ports/clock.js';
import type { DocumentStore } from '../ports/documents.js';
import { UpstreamError } from '../ports/errors.js';
import type { Geocoder } from '../ports/geocoder.js';

export interface PoliteGeocoderOptions {
    readonly inner: Geocoder;
    readonly documents: DocumentStore;
    readonly clock: Clock;
    readonly log: Logger;
    /** Waits for the reserved turn; a timer when absent. */
    readonly sleep?: (ms: number) => Promise<void>;
}

const DAY_MS = 24 * 60 * 60_000;
const WRITER = systemWriter('assist');

function timer(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function refused(reason: string): UpstreamError {
    return new UpstreamError('nominatim', 'rateLimited', { reason });
}

function dateOf(value: Parameters<typeof timestampToDate>[0] | undefined): number {
    return value === undefined ? 0 : timestampToDate(value).getTime();
}

/** Reserves the next free second for this request; how long to wait for it, or a refusal when cooling or too far. */
async function reserveTurn(options: PoliteGeocoderOptions): Promise<number> {
    const now = options.clock.now().getTime();
    return options.documents.transaction(async (transaction) => {
        const state = await transaction.get(FIRESTORE_PATHS.assistState, assistStateDocSchema);
        if (dateOf(state?.nominatimCoolUntil) > now) {
            throw refused('COOLING_DOWN');
        }
        const turn = Math.max(now, dateOf(state?.nominatimNextAt));
        if (turn - now > NOMINATIM_MAX_WAIT_MS) {
            throw refused('QUEUE_FULL');
        }
        await transaction.set(FIRESTORE_PATHS.assistState, assistStateDocSchema, {
            ...state,
            nominatimNextAt: timestampFromDate(new Date(turn + NOMINATIM_MIN_INTERVAL_MS)),
            updatedBy: WRITER,
            updatedAt: timestampFromDate(new Date(now)),
        });
        return turn - now;
    });
}

/** After a refusal: no request until the backed-off cool-down (or the longer `Retry-After`) ends. */
async function recordRefusal(options: PoliteGeocoderOptions, retryAfterSeconds = 0): Promise<void> {
    const now = options.clock.now();
    const strikes = await options.documents.transaction(async (transaction) => {
        const state = await transaction.get(FIRESTORE_PATHS.assistState, assistStateDocSchema);
        const next = Math.min((state?.nominatimStrikes ?? 0) + 1, 64);
        const coolMs = Math.max(nominatimBackoffMinutes(next) * 60_000, retryAfterSeconds * 1000);
        await transaction.set(FIRESTORE_PATHS.assistState, assistStateDocSchema, {
            ...state,
            nominatimCoolUntil: timestampFromDate(new Date(now.getTime() + coolMs)),
            nominatimStrikes: next,
            updatedBy: WRITER,
            updatedAt: timestampFromDate(now),
        });
        return next;
    });
    options.log.warn('nominatim refused: backing off', { strikes, minutes: nominatimBackoffMinutes(strikes) });
}

/** After a success: the strikes start again (written only when there were some). */
async function clearStrikes(options: PoliteGeocoderOptions): Promise<void> {
    const now = options.clock.now();
    await options.documents.transaction(async (transaction) => {
        const state = await transaction.get(FIRESTORE_PATHS.assistState, assistStateDocSchema);
        if (state !== undefined && (state.nominatimStrikes ?? 0) > 0) {
            await transaction.set(FIRESTORE_PATHS.assistState, assistStateDocSchema, {
                ...state,
                nominatimStrikes: 0,
                updatedBy: WRITER,
                updatedAt: timestampFromDate(now),
            });
        }
    });
}

/** The cached answer of `key`, when one is still fresh; `found: false` when there is none. */
async function cached(options: PoliteGeocoderOptions, path: string): Promise<{ readonly found: boolean; readonly value?: unknown }> {
    const doc = await options.documents.get(path, nominatimCacheDocSchema);
    if (doc === undefined || timestampToDate(doc.expiresAt) <= options.clock.now()) {
        return { found: false };
    }
    const value: unknown = JSON.parse(doc.answer);
    return value === null ? { found: true } : { found: true, value };
}

async function remember(options: PoliteGeocoderOptions, path: string, query: string, value: unknown): Promise<void> {
    const now = options.clock.now();
    await options.documents.set(path, nominatimCacheDocSchema, {
        query: query.slice(0, 400),
        answer: JSON.stringify(value ?? null),
        expiresAt: timestampFromDate(new Date(now.getTime() + GEOCODE_CACHE_DAYS * DAY_MS)),
        updatedBy: WRITER,
        updatedAt: timestampFromDate(now),
    });
}

/** One request at its turn; a refusal (429, 403, 629, 509) backs off and is thrown on to the caller. */
async function ask<T>(options: PoliteGeocoderOptions, call: () => Promise<T>): Promise<T> {
    await (options.sleep ?? timer)(await reserveTurn(options));
    try {
        const value = await call();
        await clearStrikes(options);
        return value;
    } catch (error) {
        if (error instanceof UpstreamError && error.failure === 'rateLimited') {
            await recordRefusal(options, error.retryAfterSeconds);
        }
        throw error;
    }
}

async function politely<T>(options: PoliteGeocoderOptions, key: string, call: () => Promise<T | undefined>): Promise<T | undefined> {
    const path = FIRESTORE_PATHS.nominatimCache(createHash('sha256').update(key, 'utf8').digest('hex'));
    const hit = await cached(options, path);
    if (hit.found) {
        // Only this geocoder writes the cache, with the inner geocoder's own answer for the same kind of query.
        return hit.value as T | undefined;
    }
    const value = await ask(options, call);
    await remember(options, path, key, value);
    return value;
}

export function createPoliteGeocoder(options: PoliteGeocoderOptions): Geocoder {
    return {
        reverse: (request) => politely(options, nominatimQueryKey(request, request.lang), () => options.inner.reverse(request)),
        search: (request) => politely(options, nominatimQueryKey(request, request.lang), () => options.inner.search(request)),
    };
}
