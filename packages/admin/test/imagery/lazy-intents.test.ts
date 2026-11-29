// The Imagery area's lazy parts (`lazy-intents.ts`): before a part's chunk arrives nothing of it runs, and a chunk that does not
// arrive is said, offers no map, joins none, runs no order action and sends no file.
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ContentServices } from '../../src/content/services.js';
import type { UploadState } from '../../src/imagery/upload-state.js';

const FILE = { name: 'plan-1911.tif', size: 8, slice: () => new Blob([new Uint8Array([0x49, 0x49, 0x2a, 0x00])]) };

function services(): { readonly services: ContentServices; readonly notify: ReturnType<typeof vi.fn> } {
    const notify = vi.fn();
    return { services: { notify, uploads: { start: vi.fn() } } as unknown as ContentServices, notify };
}

describe('the Imagery area lazy parts', () => {
    afterEach(() => {
        vi.doUnmock('../../src/imagery/archive-join.js');
        vi.doUnmock('../../src/imagery/upload.js');
        vi.doUnmock('../../src/imagery/orders/order-actions.js');
        vi.resetModules();
    });

    it('happyPath_beforeTheUploadsChunkArrivesNothingIsBusyAndNothingRuns', async () => {
        const { uploadDoor } = await import('../../src/imagery/lazy-intents.js');
        const changes: UploadState[] = [];
        const door = uploadDoor(
            services().services,
            (state) => changes.push(state),
            () => null,
        );

        door.intents.setYear('1911');
        door.intents.startUpload();
        door.intents.cancelUpload();
        door.intents.resetUpload();

        expect(door.busy()).toBe(false);
        expect(changes).toEqual([]);
    });

    it('badPath_chunksThatDoNotArriveAreSaidAndRunNothing', async () => {
        vi.resetModules();
        for (const path of [
            '../../src/imagery/archive-join.js',
            '../../src/imagery/upload.js',
            '../../src/imagery/orders/order-actions.js',
        ]) {
            vi.doMock(path, () => {
                throw new Error('chunk failed');
            });
        }
        const { archiveJoinIntents, orderIntents, uploadDoor } = await import('../../src/imagery/lazy-intents.js');
        const { services: svc, notify } = services();
        const join = archiveJoinIntents(svc);
        const orders = orderIntents(svc, () => undefined);
        const door = uploadDoor(
            svc,
            () => undefined,
            () => 'plan-1911',
        );

        await expect(join.archiveJoinCandidates({ id: 'ar-north', layerId: 'n', year: 1978 })).resolves.toEqual([]);
        await expect(join.joinArchive(['ar-north', 'rg-south'])).resolves.toBeNull();
        await expect(orders.markOrdered('s1')).resolves.toBe(false);
        await expect(orders.checkOrder('s1')).resolves.toBe(false);
        await expect(orders.cancelOrder('s1')).resolves.toBe(false);
        await expect(orders.markUnusable('s1', 'clouds')).resolves.toBe(false);
        await door.intents.chooseFile(FILE);

        expect(door.busy()).toBe(false);
        expect(notify).toHaveBeenCalledWith({ key: 'adminShell.page.failed' });
    });
});
