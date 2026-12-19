import { describe, expect, it } from 'vitest';

import { imageryFunnels } from '../../../src/admin/imagery/imagery-funnels.js';
import type { UploadStatePort } from '../../../src/admin/imagery/imagery-port.js';
import { imageryState } from './fixtures.js';

function upload(overrides: Partial<UploadStatePort>): UploadStatePort {
    return { ...imageryState().upload, ...overrides };
}

describe('imageryFunnels', () => {
    it('happyPath_findTabTracksUsgsStepsAndCompletesOnImport', () => {
        expect(imageryFunnels(imageryState({ tab: 'find' }))).toEqual([
            {
                wizard: 'usgs_import',
                order: ['search', 'choose', 'import'],
                step: 'search',
                done: [],
                errors: {},
                complete: false,
            },
        ]);

        const chosen = imageryState({
            tab: 'find',
            search: { ...imageryState().search, phase: 'done' },
            detail: { kind: 'scene', id: 'DS1035-1057DA023' },
        });
        expect(imageryFunnels(chosen)).toMatchObject([{ step: 'import', done: ['search', 'choose'], complete: false }]);

        const importing = imageryState({
            tab: 'find',
            search: { ...imageryState().search, phase: 'done' },
            detail: { kind: 'scene', id: 'DS1035-1057DA023' },
            importing: 'DS1035-1057DA023',
        });
        expect(imageryFunnels(importing)).toMatchObject([{ done: ['search', 'choose', 'import'], complete: true }]);
    });

    it('badPath_findTabRecordsSearchAndImportErrorsAndWorkTabHasNoFunnel', () => {
        const failed = imageryState({
            tab: 'find',
            search: { ...imageryState().search, phase: 'failed', error: { key: 'apiError.imagery.notTiff' } },
            detail: { kind: 'version', id: 'job-1966' },
            importRefusal: { id: 'DS1035-1057DA023', notice: { key: 'adminContent.imagery.upload.interrupted' } },
        });
        expect(imageryFunnels(failed)).toMatchObject([
            {
                done: [],
                errors: {
                    search: 'apiError.imagery.notTiff',
                    import: 'adminContent.imagery.upload.interrupted',
                },
                complete: false,
            },
        ]);

        expect(imageryFunnels(imageryState({ tab: 'work' }))).toEqual([]);
    });

    it('happyPath_uploadTabTracksFileYearUploadAndCheckUntilDone', () => {
        const idle = imageryState({ tab: 'upload', upload: upload({ phase: 'idle', fileName: null, needsYear: true, year: '' }) });
        expect(imageryFunnels(idle)).toEqual([
            {
                wizard: 'upload',
                order: ['choose', 'year', 'upload', 'check'],
                step: 'choose',
                done: [],
                errors: {},
                complete: false,
            },
        ]);

        const ready = imageryState({
            tab: 'upload',
            upload: upload({ phase: 'ready', fileName: 'Plan 1911.tif', needsYear: true, year: '1911' }),
        });
        expect(imageryFunnels(ready)).toMatchObject([{ step: 'upload', done: ['choose', 'year'], complete: false }]);

        const checking = imageryState({
            tab: 'upload',
            upload: upload({ phase: 'checking', fileName: 'Plan 1911.tif', needsYear: false, year: '' }),
        });
        expect(imageryFunnels(checking)).toMatchObject([{ step: 'check', done: ['choose', 'year', 'upload'], complete: false }]);

        const done = imageryState({
            tab: 'upload',
            upload: upload({ phase: 'done', fileName: 'Plan 1911.tif', needsYear: false, year: '' }),
        });
        expect(imageryFunnels(done)).toMatchObject([{ done: ['choose', 'year', 'upload', 'check'], complete: true }]);
    });

    it('badPath_uploadTabMapsRefusedAndFailedPhasesToTheirStepsAndFallbackCodes', () => {
        const refusedWithKey = imageryState({
            tab: 'upload',
            upload: upload({ phase: 'refused', fileName: 'Plan 1911.tif', refusal: { key: 'apiError.imagery.notTiff' } }),
        });
        expect(imageryFunnels(refusedWithKey)).toMatchObject([
            { done: ['year'], errors: { choose: 'apiError.imagery.notTiff' }, complete: false },
        ]);

        const refusedFallback = imageryState({
            tab: 'upload',
            upload: upload({ phase: 'refused', fileName: 'Plan 1911.tif', refusal: null }),
        });
        expect(imageryFunnels(refusedFallback)).toMatchObject([{ errors: { choose: 'upload.refused' } }]);

        const failedUpload = imageryState({
            tab: 'upload',
            upload: upload({
                phase: 'failed',
                fileName: 'Plan 1911.tif',
                jobId: null,
                refusal: { key: 'adminContent.imagery.upload.interrupted' },
            }),
        });
        expect(imageryFunnels(failedUpload)).toMatchObject([{ errors: { upload: 'adminContent.imagery.upload.interrupted' } }]);

        const failedCheck = imageryState({
            tab: 'upload',
            upload: upload({ phase: 'failed', fileName: 'Plan 1911.tif', jobId: 'job-1966', refusal: null }),
        });
        expect(imageryFunnels(failedCheck)).toMatchObject([{ errors: { check: 'upload.failed' } }]);
    });
});
