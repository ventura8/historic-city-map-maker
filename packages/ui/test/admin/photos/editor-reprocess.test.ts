import { translateApiError } from '@hcm/shared';
import { html } from 'lit';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { HcmAdminPhotoEditor } from '../../../src/admin/photos/hcm-admin-photo-editor.js';
import type { PhotoEditorPort } from '../../../src/admin/photos/photos-port.js';
import { cleanup, deep, deepAll, deepText, defineAll, mount, updated } from '../shell/fake-app.js';
import { area, editor, photosState } from './fixtures.js';

async function open(overrides: Partial<PhotoEditorPort> = {}, readOnly = false) {
    const state = editor({ hasOriginal: true, ...overrides });
    const photos = area(photosState({ editor: state }));
    const element = await mount<HcmAdminPhotoEditor>(
        html`<hcm-admin-photo-editor
            .editor=${state}
            .intents=${photos.intents}
            .readOnly=${readOnly}
            locale="en"
        ></hcm-admin-photo-editor>`,
    );
    await updated(element);
    return { element, photos };
}

function buttons(element: HTMLElement, label: string) {
    return deepAll(element, 'hcm-button').filter((button) => button.textContent.trim() === label);
}

function button(element: HTMLElement, label: string): HTMLElement {
    const [found] = buttons(element, label);
    if (found === undefined) {
        throw new Error(`Missing button: ${label}`);
    }
    return deep(found, 'button');
}

describe('Process again in the photo editor', () => {
    beforeAll(defineAll);
    afterEach(cleanup);

    it('happyPath_requestsNewCopiesAndExplainsThatThePhotoStaysVisible', async () => {
        const { element, photos } = await open();
        button(element, 'Process again').click();
        expect(photos.named('reprocess')).toHaveLength(1);
        element.editor = editor({ hasOriginal: true, reprocess: { phase: 'processing', error: null } });
        await updated(element);
        const message = 'The photo is being made again from its original. It stays visible on the map meanwhile.';
        expect(deepText(element)).toContain(message);
    });

    it('badPath_aMissingOriginalOffersTheReplacementChooser', async () => {
        const { element } = await open({ reprocess: { phase: 'failed', error: 'apiError.notFound' } });
        expect(deepText(element)).toContain('The original is no longer kept. Replace the picture to make a new public copy.');
        const choose = vi.spyOn(deep(element, 'input.file-input'), 'click');
        button(element, 'Replace image').click();
        expect(choose).toHaveBeenCalledOnce();
    });

    it('badPath_otherFailuresShowTheirTranslatedReason', async () => {
        const { element } = await open({ reprocess: { phase: 'failed', error: 'apiError.unavailable' } });
        expect(deepText(element)).toContain(translateApiError('en', 'apiError.unavailable'));
    });

    it.each(['uploader', 'moderator', null] as const)('badPath_hiddenForRole_%s', async (role) => {
        const { element } = await open({ role });
        expect(buttons(element, 'Process again')).toEqual([]);
    });

    it('badPath_hiddenWithoutAnOriginal', async () => {
        const { element } = await open({ hasOriginal: false });
        expect(buttons(element, 'Process again')).toEqual([]);
    });

    it('happyPath_saysThatTheNewCopyIsReady', async () => {
        const { element } = await open({ reprocess: { phase: 'done', error: null } });
        expect(deepText(element)).toContain('The new public copy is ready, made from the original at its full size.');
        expect((button(element, 'Process again') as HTMLButtonElement).disabled).toBe(false);
    });

    it.each(['uploading', 'processing'] as const)('badPath_disabledWhileAReplacementIs_%s', async (phase) => {
        const replace = { phase, percent: 5, error: null, params: null, duplicateOf: null };
        const { element } = await open({ replace });
        expect((button(element, 'Process again') as HTMLButtonElement).disabled).toBe(true);
    });

    it.each([true, false])('badPath_disabledWhenReadOnlyOrRequesting_%s', async (readOnly) => {
        const reprocess = readOnly ? null : { phase: 'requesting' as const, error: null };
        const { element } = await open({ reprocess }, readOnly);
        expect((button(element, 'Process again') as HTMLButtonElement).disabled).toBe(true);
    });
});
