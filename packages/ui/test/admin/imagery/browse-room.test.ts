/**
 * The room of a scene's preview (`scene-detail.ts`, `imagery-styles.ts`): the same while it loads, with the row's crop, with the
 * larger picture and after a failure, so the order's buttons under it stay where the admin points.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { cleanup, deep, updated } from '../shell/fake-app.js';
import { defineImagery, imageryPage, imageryState } from './fixtures.js';

const SCENE = { kind: 'scene' as const, id: 'DS1035-1057DA023' };

describe("<hcm-imagery-page>: the room of a scene's preview", () => {
    beforeAll(defineImagery);
    afterEach(cleanup);

    it('badPath_aPreviewThatComesLateOrNeverKeepsTheRoomItHadWhileLoading @S-A13-BAD-LATE-PREVIEW', async () => {
        const { element, area } = await imageryPage(imageryState({ detail: SCENE, browse: {} }), { params: ['scene', SCENE.id] });
        const room = (): number => deep(element, '.browse-frame').getBoundingClientRect().height;
        const loading = room();
        // The row's crop and the larger picture seldom have the same shape.
        const picture = (width: number, height: number): string =>
            `data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}"/>`;
        const ready = { status: 'ready' as const, url: picture(100, 100) };
        area.set({ browse: { [SCENE.id]: ready } });
        await updated(element);
        await (deep(element, 'img.browse') as HTMLImageElement).decode();
        const crop = room();
        area.set({ browse: { [SCENE.id]: { ...ready, preview: picture(100, 900) } } });
        await updated(element);
        await (deep(element, 'img.browse') as HTMLImageElement).decode();
        const preview = room();
        area.set({ browse: { [SCENE.id]: { status: 'failed', error: { key: 'apiError.imagery.browseUnavailable' } } } });
        await updated(element);

        expect(loading).toBeGreaterThan(100);
        expect([crop, preview, room()]).toEqual([loading, loading, loading]);
    });
});
