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

/**
 * The most pixels the web copy of a kept scan holds. libvips shrinks a scan window by window (`sequentialRead`), so the peak
 * is the scan's file bytes plus the output's pixels and the WebP encoder's ARGB copy of them: 48 MP is about 0.4 GiB, which
 * keeps the callable within 1 GiB for any scan under `PHOTO_LIMITS.maxInputPixels` (549 MiB of 512 MiB used, 2026-11-29).
 * A scan the archive worker already saved at its native size (`nativeImage`) is copied, never decoded.
 */
export const MAP_PICTURE_MAX_PIXELS = 48_000_000;

/** The long edge of the web copy: original size within 48 MP, scaled down for that budget or WebP's 16383 px edge limit. */
export function webLongEdge(width: number, height: number): number {
    const longEdge = Math.max(width, height);
    const pixels = width * height;
    return Math.min(16_383, longEdge, Math.floor(longEdge * Math.sqrt(MAP_PICTURE_MAX_PIXELS / pixels)));
}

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
