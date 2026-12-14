import { describe, expect, it } from 'vitest';

import { georefFunnel } from '../../../src/admin/georef/georef-funnel.js';
import { georefState, georefVersion } from '../imagery/fixtures.js';

describe('georefFunnel', () => {
    it('badPath_returnsNullUntilTheVersionIsRead', () => {
        expect(georefFunnel(georefState({ version: null }))).toBeNull();
    });

    it('happyPath_startsAtPointsWithNoErrorsWhenNoPairsArePlaced', () => {
        const base = georefState();
        const snapshot = georefFunnel(
            georefState({
                pairs: [],
                fit: { ...base.fit, refusal: 'too-few' },
            }),
        );

        expect(snapshot).toEqual({
            wizard: 'georef',
            order: ['points', 'save', 'approve'],
            step: 'points',
            done: [],
            errors: {},
            complete: false,
            counts: { points: 0 },
        });
    });

    it('happyPath_advancesThroughSaveAndApproveToCompletion', () => {
        const readyToSave = georefFunnel(georefState());
        expect(readyToSave).toEqual({
            wizard: 'georef',
            order: ['points', 'save', 'approve'],
            step: 'save',
            done: ['points'],
            errors: {},
            complete: false,
            counts: { points: 4 },
        });

        const dirtyAfterSave = georefFunnel(georefState({ saved: 'job-1966', dirty: true }));
        expect(dirtyAfterSave?.step).toBe('save');
        expect(dirtyAfterSave?.done).toEqual(['points']);

        const awaitingApproval = georefFunnel(georefState({ saved: 'job-1966', dirty: false }));
        expect(awaitingApproval?.step).toBe('approve');
        expect(awaitingApproval?.done).toEqual(['points', 'save']);
        expect(awaitingApproval?.complete).toBe(false);

        const approved = georefFunnel(
            georefState({
                saved: 'job-1966',
                dirty: false,
                version: georefVersion({ state: 'published' }),
            }),
        );
        expect(approved).toEqual({
            wizard: 'georef',
            order: ['points', 'save', 'approve'],
            step: 'approve',
            done: ['points', 'save', 'approve'],
            errors: {},
            complete: true,
            counts: { points: 4 },
        });
    });

    it('badPath_reportsFitAndSaveRefusalsAsStepErrors', () => {
        const base = georefState();
        const snapshot = georefFunnel(
            georefState({
                fit: { ...base.fit, refusal: 'degenerate' },
                refusal: { key: 'apiError.imagery.gcpOutside' },
            }),
        );

        expect(snapshot).toEqual({
            wizard: 'georef',
            order: ['points', 'save', 'approve'],
            step: 'points',
            done: [],
            errors: {
                points: 'georef.degenerate',
                save: 'apiError.imagery.gcpOutside',
            },
            complete: false,
            counts: { points: 4 },
        });
    });
});
