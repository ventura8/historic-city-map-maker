import { isStaffRole, type ApiErrorCode } from '@hcm/shared';

import { CallableFailure } from '../firebase/ports.js';
import type { PhotosServices } from './ports.js';

export interface ReprocessState {
    readonly phase: 'requesting' | 'processing' | 'failed';
    readonly error: ApiErrorCode | null;
}

/** Requests new public copies without changing the photo's draft or publication. */
export async function reprocessPhoto(
    services: Pick<PhotosServices, 'cityId' | 'callables' | 'readOnly' | 'cityRole' | 'log'>,
    photoId: string,
    changed: (state: ReprocessState) => void,
): Promise<void> {
    if (services.readOnly() || !isStaffRole(services.cityRole())) {
        return;
    }
    changed({ phase: 'requesting', error: null });
    try {
        await services.callables.call('photos.reprocess', { cityId: services.cityId, photoId });
        changed({ phase: 'processing', error: null });
    } catch (error) {
        const reason = error instanceof CallableFailure ? error.details.code : 'apiError.internal';
        services.log.warn('photo reprocessing request refused', { cityId: services.cityId, photoId, reason });
        changed({ phase: 'failed', error: reason });
    }
}
