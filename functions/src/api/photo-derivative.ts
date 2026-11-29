import {
    DERIVATIVE_WRITTEN_AT,
    IMMUTABLE_CACHE_CONTROL,
    STORAGE_PATHS,
    publicObjectUrl,
    type PhotoUpload,
    type PhotoVariant,
} from '@hcm/shared';

import { UpstreamError } from '../ports/errors.js';
import type { Ports } from '../ports/index.js';

type DerivativeDeps = Pick<Ports, 'clock' | 'blobs' | 'config'>;

export async function store(
    deps: DerivativeDeps,
    upload: Pick<PhotoUpload, 'cityId' | 'photoId'>,
    sha256: string,
    derivative: { readonly bytes: Uint8Array; readonly variant: PhotoVariant },
): Promise<string> {
    const path = STORAGE_PATHS.photoDerivative(upload.cityId, upload.photoId, sha256, derivative.variant);
    await deps.blobs
        .write('public', path, derivative.bytes, {
            contentType: 'image/webp',
            cacheControl: IMMUTABLE_CACHE_CONTROL,
            ifGenerationMatch: 0,
            customMetadata: { [DERIVATIVE_WRITTEN_AT]: deps.clock.now().toISOString() },
        })
        .catch((error: unknown) => {
            if (!(error instanceof UpstreamError && error.failure === 'conflict')) {
                throw error;
            }
        });
    return publicObjectUrl(deps.config.buckets.public, path);
}
