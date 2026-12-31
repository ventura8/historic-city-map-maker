/**
 * Process again (behaviour A37): `photos.reprocess` copies the kept original into a new upload, which `photos.onUpload`
 * turns into new public copies in one write. The editor follows that write here, as `PhotoReplacement` does for a new
 * file: the copies are ready, or they could not be made and the document says why.
 */
import { isStaffRole, type ApiErrorCode, type PhotoDoc } from '@hcm/shared';

import type { Stored } from '../content/services.js';
import { CallableFailure } from '../firebase/ports.js';
import type { PhotosServices } from './ports.js';
import { isServerWrite, refusalOf } from './replace.js';

export interface ReprocessState {
    readonly phase: 'requesting' | 'processing' | 'done' | 'failed';
    readonly error: ApiErrorCode | null;
}

export interface ReprocessDeps {
    readonly services: Pick<PhotosServices, 'cityId' | 'callables' | 'readOnly' | 'cityRole' | 'log'>;
    readonly changed: () => void;
}

/** Why the copies were not made: recorded in `replacement` for a photo with an image, else in `processingError`. */
function errorOf(before: PhotoDoc, after: PhotoDoc): ApiErrorCode | null {
    if (after.replacement !== undefined && refusalOf(before, after) !== null) {
        return after.replacement.error;
    }
    return after.processing === 'failed' ? failureOf(after) : null;
}

function failureOf(photo: PhotoDoc): ApiErrorCode {
    return photo.processingError ?? 'apiError.internal';
}

function resultOf(before: PhotoDoc, after: PhotoDoc): ReprocessState {
    const error = errorOf(before, after);
    return { phase: error === null ? 'done' : 'failed', error };
}

export class PhotoReprocess {
    readonly #deps: ReprocessDeps;
    #state: ReprocessState | null = null;
    #start: Stored<PhotoDoc> | null = null;
    /** The server's answer, when it came before the callable's own. */
    #result: ReprocessState | null = null;

    constructor(deps: ReprocessDeps) {
        this.#deps = deps;
    }

    get state(): ReprocessState | null {
        return this.#state;
    }

    /** Requests new public copies without changing the photo's draft or publication. */
    async start(photo: Stored<PhotoDoc>): Promise<void> {
        const { services } = this.#deps;
        if (this.#start !== null || services.readOnly() || !isStaffRole(services.cityRole())) {
            return;
        }
        this.#start = photo;
        this.#set({ phase: 'requesting', error: null });
        try {
            await services.callables.call('photos.reprocess', { cityId: services.cityId, photoId: photo.id });
            this.#requested();
        } catch (error) {
            this.#refused(photo.id, error);
        }
    }

    #refused(photoId: string, error: unknown): void {
        const { services } = this.#deps;
        const reason = error instanceof CallableFailure ? error.details.code : 'apiError.internal';
        services.log.warn('photo reprocessing request refused', { cityId: services.cityId, photoId, reason });
        this.#finish({ phase: 'failed', error: reason });
    }

    /** A snapshot of the photo: the server's write after the request ends it. */
    snapshot(stored: Stored<PhotoDoc> | null): void {
        const start = this.#start;
        if (start === null || !isServerWrite(start, stored)) {
            return;
        }
        this.#result = resultOf(start.data, stored.data);
        if (this.#state?.phase === 'processing') {
            this.#finish(this.#result);
        }
    }

    #requested(): void {
        if (this.#result !== null) {
            this.#finish(this.#result);
            return;
        }
        this.#set({ phase: 'processing', error: null });
    }

    #finish(state: ReprocessState): void {
        this.#start = null;
        this.#result = null;
        this.#set(state);
    }

    #set(state: ReprocessState): void {
        this.#state = state;
        this.#deps.changed();
    }
}
