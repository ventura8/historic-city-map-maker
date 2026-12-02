import { describe, expect, it } from 'vitest';

import { imageryQueueLocalReplaceRequestSchema, workerLocalImportFailedRequestSchema } from '../../src/api/local-import.js';
import { LOCAL_IMPORT_PENDING, localImportPathSchema } from '../../src/schemas/local-import.js';

describe('M20 §23 local replacements', () => {
    it('happyPath_aHostPathOrAZipEntryIsARequestThePathSchemaTakes', () => {
        for (const path of [
            '/home/owner/Downloads/Bucuresti 1852.jpg',
            '/home/owner/Downloads/harti.zip:Harti/1895/',
            'C:\\Users\\o\\a.tif',
        ]) {
            expect(localImportPathSchema.safeParse(path).success).toBe(true);
        }
        expect(new Set(LOCAL_IMPORT_PENDING)).toEqual(new Set(['queued', 'reading', 'scanned']));
    });

    it('badPath_aControlCharacterDelOrNothingIsRefused', () => {
        for (const path of ['/a\u0000b', '/a\nb', '/a\u007fb', '   ']) {
            expect(localImportPathSchema.safeParse(path).success).toBe(false);
        }
    });

    it('badPath_aLayerTwiceOrAServerReasonFromAWorkerIsRefused', () => {
        const item = { layerId: 'plan-1911', path: '/home/o/Downloads/a.tif' };
        expect(imageryQueueLocalReplaceRequestSchema.safeParse({ cityId: 'bucharest', items: [item, item] }).success).toBe(false);
        expect(imageryQueueLocalReplaceRequestSchema.safeParse({ cityId: 'bucharest', items: [item] }).success).toBe(true);
        const failed = { cityId: 'bucharest', workerId: 'w-0123456789abcdef', itemId: 'li-mwzz0000-plan-1911' };
        expect(workerLocalImportFailedRequestSchema.safeParse({ ...failed, reason: 'outside-folders' }).success).toBe(true);
        expect(workerLocalImportFailedRequestSchema.safeParse({ ...failed, reason: 'no-series' }).success).toBe(false);
    });
});
