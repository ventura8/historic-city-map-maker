/**
 * Delete archive (the owner's request of 2026-12-03: a duplicate scan could not be removed, so it could be imported twice): the routed
 * archive's report deleted by `imagery.deleteArchive`, then the Upload view's list of archives (`#/imagery/upload`). The server
 * refuses an archive with an imported series, a job or a version (`apiError.imagery.archiveInUse`); the refusal is shown as it came.
 */
import type { ContentServices } from '../content/services.js';
import { refusalOf } from '../imagery/api.js';
import type { NoticeInput } from '../state/state.js';

/** Where the admin lands once the archive is gone: the Upload view, its list of the archives left. */
export const AFTER_DELETE = '#/imagery/upload';

/** What the feed shows while the call runs and after it. */
export type DeleteUpdate = (patch: { readonly deleting: boolean; readonly refusal: NoticeInput | null }) => void;

/** The archive deleted (true), or its refusal shown (false). */
export async function deleteArchive(services: ContentServices, archiveId: string, update: DeleteUpdate): Promise<boolean> {
    update({ deleting: true, refusal: null });
    try {
        await services.callables.call('imagery.deleteArchive', { cityId: services.cityId, archiveId });
        update({ deleting: false, refusal: null });
        globalThis.location.hash = AFTER_DELETE;
        return true;
    } catch (error) {
        update({ deleting: false, refusal: refusalOf(error) });
        return false;
    }
}
