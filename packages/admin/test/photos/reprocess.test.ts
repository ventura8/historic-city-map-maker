import { describe, expect, it } from 'vitest';

import type { PhotosServices } from '../../src/photos/ports.js';
import { PhotoEditor } from '../../src/photos/editor.js';
import { PhotoMemory } from '../../src/photos/session.js';
import { failure } from '../app/fakes.js';
import { CITY, file, photosWorld, seedPhoto, settle } from './world.js';

function setup(kept = true, overrides: Partial<PhotosServices> = {}) {
    const world = photosWorld(overrides);
    const original = { path: 'originals/p1.jpg', contentType: 'image/jpeg' as const, bytes: 4, sha256: 'a'.repeat(64) };
    seedPhoto(world, 'p1', kept ? { original, published: true } : {});
    const editor = new PhotoEditor('p1', {
        services: world.services,
        memory: new PhotoMemory(world.services.local),
        bounds: () => null,
        isNew: () => false,
        changed: () => undefined,
    });
    return { world, editor };
}

describe('Process again', () => {
    it('happyPath_callsTheExistingCallableAndKeepsTheDraftPublished', async () => {
        const { world, editor } = setup();
        world.callables.answer('photos.reprocess', () => ({ processing: 'pending' }));
        await editor.reprocess();
        expect(world.callables.calls).toEqual([{ name: 'photos.reprocess', request: { cityId: CITY, photoId: 'p1' } }]);
        expect(editor.state).toMatchObject({ hasOriginal: true, reprocess: { phase: 'processing', error: null } });
        expect(editor.value?.published).toBe(true);
        expect(editor.state.dirty).toEqual([]);
    });

    it('badPath_aSecondClickWhileRequestingSendsNothing', async () => {
        const { world, editor } = setup();
        let finish = (): void => undefined;
        world.callables.answer(
            'photos.reprocess',
            () =>
                new Promise((resolve) => {
                    finish = () => {
                        resolve({ processing: 'pending' });
                    };
                }),
        );
        const requested = editor.reprocess();
        expect(editor.state.reprocess?.phase).toBe('requesting');
        await editor.reprocess();
        expect(world.callables.named('photos.reprocess')).toBe(1);
        finish();
        await requested;
    });

    it('badPath_theOriginalIsGone', async () => {
        const { world, editor } = setup();
        world.callables.fail('photos.reprocess', failure('not-found', 'apiError.notFound'));
        await editor.reprocess();
        expect(editor.state.reprocess).toEqual({ phase: 'failed', error: 'apiError.notFound' });
    });

    it('badPath_withoutAKeptOriginalNothingIsSent', async () => {
        const { world, editor } = setup(false);
        await editor.reprocess();
        expect(editor.state.hasOriginal).toBe(false);
        expect(world.callables.calls).toEqual([]);
    });

    it.each(['uploader', 'moderator', null] as const)('badPath_role_%s_cannotReprocess', async (role) => {
        const { world, editor } = setup(true, { cityRole: () => role });
        await editor.reprocess();
        expect(world.callables.calls).toEqual([]);
    });

    it('badPath_revokedAccessSendsNothing', async () => {
        const { world, editor } = setup(true, { readOnly: () => true });
        await editor.reprocess();
        expect(world.callables.calls).toEqual([]);
    });

    it('badPath_anUnexpectedFailureIsShown', async () => {
        const { world, editor } = setup();
        world.callables.fail('photos.reprocess', new Error('offline'));
        await editor.reprocess();
        expect(editor.state.reprocess).toEqual({ phase: 'failed', error: 'apiError.internal' });
    });
});

const ORIGINAL = { path: 'originals/p1.jpg', contentType: 'image/jpeg' as const, bytes: 4, sha256: 'a'.repeat(64) };
const AT = { seconds: 1_798_700_000, nanoseconds: 0 };
/** A write of `photos.onUpload`, after the photo the editor read. */
const SERVER = { original: ORIGINAL, updatedBy: 'system:photos', updatedAt: AT };

describe('Process again: what the server did', () => {
    it('happyPath_theNewCopiesEndTheRequestAndAnotherCanStart', async () => {
        const { world, editor } = setup();
        world.callables.answer('photos.reprocess', () => ({ processing: 'pending' }));
        await editor.reprocess();
        seedPhoto(world, 'p1', {
            original: ORIGINAL,
            author: 'Ion',
            updatedBy: 'another-admin',
            updatedAt: { ...AT, seconds: AT.seconds - 1 },
        });
        await settle();
        expect(editor.state.reprocess?.phase).toBe('processing');
        seedPhoto(world, 'p1', { ...SERVER, published: true });
        await settle();
        expect(editor.state.reprocess).toEqual({ phase: 'done', error: null });
        await editor.reprocess();
        expect(world.callables.named('photos.reprocess')).toBe(2);
    });

    it('badPath_aRefusalRecordedOnThePhotoIsShown', async () => {
        const { world, editor } = setup();
        world.callables.answer('photos.reprocess', () => ({ processing: 'pending' }));
        await editor.reprocess();
        const replacement = { error: 'apiError.unavailable' as const, at: AT };
        seedPhoto(world, 'p1', { ...SERVER, published: true, replacement });
        await settle();
        expect(editor.state.reprocess).toEqual({ phase: 'failed', error: 'apiError.unavailable' });
    });

    it('badPath_aPhotoWithoutAnImageShowsItsProcessingError', async () => {
        const { world, editor } = setup();
        world.callables.answer('photos.reprocess', () => ({ processing: 'pending' }));
        await editor.reprocess();
        const failed = { processing: 'failed' as const, processingError: 'apiError.internal' as const };
        seedPhoto(world, 'p1', { ...SERVER, ...failed });
        await settle();
        expect(editor.state.reprocess).toEqual({ phase: 'failed', error: 'apiError.internal' });
    });

    it('happyPath_anAnswerBeforeTheCallablesOwnIsKept', async () => {
        const { world, editor } = setup();
        world.callables.answer('photos.reprocess', async () => {
            seedPhoto(world, 'p1', { ...SERVER, published: true });
            await settle();
            return { processing: 'pending' };
        });
        await editor.reprocess();
        expect(editor.state.reprocess).toEqual({ phase: 'done', error: null });
    });

    it('badPath_aReplacementOnItsWayIsNeverUndone', async () => {
        const { world, editor } = setup();
        editor.replaceImage(file('new.jpg'));
        expect(editor.state.replace?.phase).toBe('uploading');
        await editor.reprocess();
        expect(world.callables.calls).toEqual([]);
    });
});
