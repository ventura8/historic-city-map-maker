/**
 * Put back this version (`make-live-chunk.ts`) as a chunk of its own, after `lazy-landsat.ts`: fetched only on a superseded version's
 * page, so the version's page chunk (`approval-map`) keeps its budget.
 */
import type { UiLocale } from '@hcm/shared';
import type { TemplateResult } from 'lit';

import { EMPTY } from '../shell/empty.js';
import type { ImageryContext } from './context.js';
import type { VersionPagePort, VersionViewPort } from './imagery-port.js';
import type { makeLiveAction, makeLiveParams as questionParams } from './make-live-chunk.js';
import { chunkLoader, chunkTemplate, type ChunkLoader } from './orders/lazy-card.js';

export interface MakeLiveChunk {
    readonly makeLiveAction: typeof makeLiveAction;
    readonly makeLiveParams: typeof questionParams;
}

export const MAKE_LIVE_CHUNK: ChunkLoader<MakeLiveChunk> = chunkLoader(async () => import('./make-live-chunk.js'));

/** Put back this version on a superseded version's page, once its chunk is in (a loading line before); nothing on any other page. */
export function lazyMakeLive(
    context: ImageryContext,
    page: VersionPagePort,
    version: VersionViewPort | null,
    chunk: ChunkLoader<MakeLiveChunk> = MAKE_LIVE_CHUNK,
): TemplateResult {
    return version?.state === 'superseded'
        ? chunkTemplate(context, chunk, (loaded) => loaded.makeLiveAction(context, page, version))
        : EMPTY;
}

/** The question's words for the page's dialog: none until the chunk is in (its button opens the dialog only then). */
export function makeLiveParams(
    locale: UiLocale,
    page: VersionPagePort | null,
    chunk: ChunkLoader<MakeLiveChunk> = MAKE_LIVE_CHUNK,
): Readonly<Record<string, string>> {
    return chunk.loaded()?.makeLiveParams(locale, page) ?? {};
}
