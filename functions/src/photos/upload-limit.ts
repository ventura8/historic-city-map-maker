/**
 * The daily cap on an uploader's photo files (`docs/research/M13-roles.md` §2; S-A90-HAPPY-DAILY-COUNT,
 * S-A90-BAD-DAILY-LIMIT): `UPLOADS_PER_DAY` per account and city, a UTC day. `photos.onUpload` counts on
 * `contributors/{uid}`, which no client writes, so neither the page, a deleted photo nor a second browser resets it.
 */
import {
    FIRESTORE_PATHS,
    UPLOADS_PER_DAY,
    contributorDocSchema,
    systemWriter,
    timestampFromDate,
    type ContributorDoc,
    type PhotoUpload,
} from '@hcm/shared';

import type { DocumentReader } from '../ports/documents.js';
import { PhotoRefused } from './upload-image.js';

function usedOn(contributor: ContributorDoc | undefined, today: string): number {
    return contributor?.uploads?.day === today ? contributor.uploads.count : 0;
}

/** The account's document with this file counted; `PhotoRefused` when the day's files are used up. */
export async function countedUploads(reader: DocumentReader, upload: PhotoUpload, now: Date): Promise<ContributorDoc> {
    const today = now.toISOString().slice(0, 10);
    const contributor = await reader.get(FIRESTORE_PATHS.contributor(upload.cityId, upload.uid), contributorDocSchema);
    const used = usedOn(contributor, today);
    if (used >= UPLOADS_PER_DAY) {
        throw new PhotoRefused({ code: 'apiError.photo.dailyLimit' });
    }
    return {
        ...(contributor ?? { day: today, count: 0 }),
        uploads: { day: today, count: used + 1 },
        updatedBy: systemWriter('photos'),
        updatedAt: timestampFromDate(now),
    };
}
