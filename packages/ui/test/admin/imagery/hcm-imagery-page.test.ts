import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { defineHcmImageryPage, HCM_IMAGERY_PAGE_TAG } from '../../../src/admin/imagery/hcm-imagery-page.js';
import { cleanup, deep, deepAll, mount, updated } from '../shell/fake-app.js';
import { button, click, defineImagery, imageryPage, imageryState, scene, versionPage } from './fixtures.js';

describe('<hcm-imagery-page>: page shell and edge cases', () => {
    beforeAll(defineImagery);
    afterEach(cleanup);

    it('happyPath_defineHcmImageryPageIsIdempotent', () => {
        defineHcmImageryPage();

        expect(customElements.get(HCM_IMAGERY_PAGE_TAG)).toBeDefined();
    });

    it('badPath_withoutAnAppOrViewThePageRendersEmpty', async () => {
        const element = document.createElement(HCM_IMAGERY_PAGE_TAG);
        mount().append(element);
        await updated(element);

        expect(deepAll(element, 'hcm-list-detail')).toEqual([]);
    });

    it('badPath_aConfirmEventWithNoOpenQuestionDoesNothing', async () => {
        const { element, area } = await imageryPage(imageryState({ detail: { kind: 'version', id: 'job-1966' }, version: versionPage() }));
        const before = area.calls.length;

        deep(element, 'hcm-confirm-dialog').dispatchEvent(new CustomEvent('hcm-confirm'));
        await updated(element);

        expect(area.calls.length).toBe(before);
    });

    it('badPath_aFailedArchiveElementsLoadIsIgnored', async () => {
        const failed = new Promise<void>((_resolve, reject) => {
            queueMicrotask(() => {
                reject(new Error('chunk failed'));
            });
        });
        const { element, area } = await imageryPage(imageryState({ tab: 'upload' }), {}, { archiveElements: failed });
        await new Promise((resolve) => {
            queueMicrotask(() => {
                resolve(undefined);
            });
        });
        await updated(element);

        expect(area.calls).toContain('archiveElements');
    });

    it('happyPath_signedOutStateFallsBackToEmptySelfUid', async () => {
        const { element } = await imageryPage(imageryState(), { state: { user: null } });

        expect(deepAll(element, 'hcm-list-detail')).toHaveLength(1);
    });

    it('happyPath_switchingTabsAndOpeningNamedOrMissingScenes', async () => {
        const named = scene({ id: 'DS-NAMED' });
        const { element, area } = await imageryPage(
            imageryState({
                detail: { kind: 'scene', id: 'DS-NAMED' },
                scenes: { ...imageryState().scenes, items: [] },
                named: { id: 'DS-NAMED', scene: named, status: 'ready', failure: null },
            }),
        );

        deep(element, 'hcm-segmented-button').dispatchEvent(new CustomEvent('hcm-change', { detail: { value: 'work' } }));
        await updated(element);

        expect(area.calls).toContain('setTab "work"');
        expect(deepAll(element, '.pane[data-scene]')).toHaveLength(1);
    });

    it('happyPath_archiveReportDetailAndGuardResumeConfirm', async () => {
        const { element, area } = await imageryPage(
            imageryState({
                detail: { kind: 'archive', id: 'ar-1234' },
                guard: { paused: true, spendUsd: 12, limitUsd: 10 },
            }),
        );

        click(button(element, 'Resume processing'));
        await updated(element);
        deep(element, 'hcm-confirm-dialog').dispatchEvent(new CustomEvent('hcm-confirm'));
        await updated(element);

        expect(deep(element, 'hcm-archive-report').getAttribute('archive')).toBe('ar-1234');
        expect(area.calls).toContain('resumeGuard');
    });
});
