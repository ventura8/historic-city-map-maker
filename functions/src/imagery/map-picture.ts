import '../global-options.js';

import { createHash } from 'node:crypto';

import {
    FIRESTORE_PATHS,
    PHOTO_LIMITS,
    IMMUTABLE_CACHE_CONTROL,
    STORAGE_PATHS,
    publicObjectUrl,
    RASTER_PATHS,
    layerVersionDocSchema,
    photoDocSchema,
    type CallableRequest,
    type LayerVersionDoc,
} from '@hcm/shared';

import type { VerifiedCaller } from '../api/access.js';
import { ApiError } from '../api/api-error.js';
import { defineCallable, type CallableDeps } from '../api/callable.js';
import { store, webLongEdge } from '../api/photo-derivative.js';
import type { Ports } from '../ports/index.js';
import { stampOf } from './records.js';

type Deps = Pick<Ports, 'documents' | 'images' | 'blobs' | 'clock' | 'config'>;
type Request = CallableRequest<'imagery.keepMapPicture'>;

type Rights = NonNullable<LayerVersionDoc['rights']>;
/** What a photo may carry: `etalab-2.0` is a satellite layer's (M32), never an archive scan's. */
const NOT_A_PHOTOS = ['unclear', 'unknown', 'etalab-2.0'] as const;
type PublishableLicence = Exclude<Rights['licence'], (typeof NOT_A_PHOTOS)[number]>;

function publishable(licence: Rights['licence']): licence is PublishableLicence {
    return !NOT_A_PHOTOS.some((refused) => refused === licence);
}

/** The archive card's rights may go on the public map: cleared, with a licence that can be published. */
function clearRights(version: LayerVersionDoc): Rights & { licence: PublishableLicence } {
    const rights = version.rights;
    if (rights?.state !== 'clear' || !publishable(rights.licence)) {
        throw new ApiError('apiError.imagery.rightsUnconfirmed');
    }
    return { ...rights, licence: rights.licence };
}

function rightsOf(version: LayerVersionDoc) {
    const rights = clearRights(version);
    const credit = [rights.author, rights.publisher, rights.sourceLabel].find((name) => name !== undefined && name !== '');
    if (credit === undefined) {
        throw new ApiError('apiError.imagery.rightsUnconfirmed');
    }
    return { license: rights.licence, credit: credit.slice(0, 100) };
}

/** The end of a range printed on the archive card (`1842–1843`) whose start is the catalogued year, else null. */
function printedEnd(version: LayerVersionDoc): number | null {
    const match = /^(\d{4})\s*[-–—]\s*(\d{4})$/u.exec(version.rights?.year ?? '');
    return match !== null && Number(match[1]) === version.year ? Number(match[2]) : null;
}

/** The date range printed on the archive card, provided its start agrees with the catalogued year. */
function endYearOf(version: LayerVersionDoc): { yearEnd?: number } {
    const end = printedEnd(version);
    return end !== null && end >= version.year && end <= 2100 ? { yearEnd: end } : {};
}

/** An archive version waiting for points, with its scan stored. */
function parkedScan(version: LayerVersionDoc | undefined): version is LayerVersionDoc & { scan: NonNullable<LayerVersionDoc['scan']> } {
    return version?.origin === 'archive' && version.state === 'needs_gcps' && version.scan !== undefined;
}

function scanOf(version: LayerVersionDoc | undefined, request: Request) {
    if (!parkedScan(version)) {
        throw new ApiError('apiError.imagery.versionState');
    }
    const path = RASTER_PATHS.version(request.cityId, version.layerId, request.versionId, 'scan.tif');
    if (version.scan.path !== path) {
        throw new ApiError('apiError.imagery.versionState');
    }
    return { version, scan: version.scan, path, rights: rightsOf(version) };
}

async function nativeImage(deps: Deps, request: Request, photoId: string, version: LayerVersionDoc) {
    const picture = version.help?.stitched?.mapPicture;
    if (picture === undefined) {
        return undefined;
    }
    const path = RASTER_PATHS.version(request.cityId, version.layerId, request.versionId, 'map-picture.jpg');
    const target = STORAGE_PATHS.photoDerivative(request.cityId, photoId, picture.sha256, 'web').replace(/full\.webp$/u, 'map.jpg');
    await deps.blobs.copy({ bucket: 'private', path }, { bucket: 'public', path: target }, { cacheControl: IMMUTABLE_CACHE_CONTROL });
    return { url: publicObjectUrl(deps.config.buckets.public, target), w: picture.width, h: picture.height };
}

async function keepPicture(deps: Deps, caller: VerifiedCaller, request: Request) {
    const { cityId, versionId } = request;
    const source = FIRESTORE_PATHS.layerVersion(cityId, versionId);
    const { version, path, scan } = scanOf(await deps.documents.get(source, layerVersionDocSchema), request);
    const bytes = await deps.blobs.read('private', path);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (scan.sha256 !== sha256) {
        throw new ApiError('apiError.imagery.versionState');
    }
    const photoId = 'map-' + createHash('sha256').update(versionId).digest('hex').slice(0, 32);
    const upload = { cityId, photoId };
    const render = async (variant: 'web' | 'thumb', longEdge: number) => {
        const result = await deps.images.webp(bytes, { longEdge, quality: PHOTO_LIMITS.webQuality });
        const url = await store(deps, upload, sha256, { variant, ...result });
        return { url, w: result.width, h: result.height };
    };
    const web = (await nativeImage(deps, request, photoId, version)) ?? (await render('web', webLongEdge(scan.width, scan.height)));
    const thumb = await render('thumb', PHOTO_LIMITS.thumbLongEdge);
    const stamp = stampOf(caller.uid, deps.clock.now());
    const target = FIRESTORE_PATHS.photo(cityId, photoId);
    await deps.documents.transaction(async (transaction) => {
        const fresh = scanOf(await transaction.get(source, layerVersionDocSchema), request);
        const existing = await transaction.get(target, photoDocSchema);
        if (fresh.scan.sha256 !== sha256) {
            throw new ApiError('apiError.imagery.versionState');
        }
        if (existing === undefined) {
            await transaction.set(target, photoDocSchema, {
                kind: 'map',
                title: fresh.version.label,
                year: fresh.version.year,
                ...endYearOf(fresh.version),
                ...fresh.rights,
                processing: 'done',
                published: false,
                image: { web: web.url, thumb: thumb.url, sha256, w: web.w, h: web.h },
                createdBy: caller.uid,
                createdAt: stamp.updatedAt,
                ...stamp,
            });
        }
    });
    return { photoId };
}

export function keepMapPictureFunction(getDeps: () => Deps & CallableDeps) {
    return defineCallable('imagery.keepMapPicture', keepPicture, getDeps);
}
