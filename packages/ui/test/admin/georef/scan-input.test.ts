// The scan pane's input helpers (`scan-input.ts`): keyboard commands, arrow steps, linked camera angle, drag pan/turn, image loading
// and the sharper scan's holder.
import { describe, expect, it, vi } from 'vitest';

import {
    ARROW_STEPS,
    COMMANDS,
    DetailTiles,
    draggedView,
    followed,
    imageOf,
    TURN_STEP,
    type Gesture,
} from '../../../src/admin/georef/scan-input.js';

const MAGIC = 0x544d4348;
const PANE = { width: 400, height: 240 };

/** A minimal valid tiles file of `sizes.length` tiles. */
function tilesFile(sizes: readonly number[]): Blob {
    const header = [MAGIC, 1, 1024, 2500, 1100, sizes.length];
    const first = 24 + 4 * (sizes.length + 1);
    const offsets = sizes.reduce<number[]>((all, size) => [...all, (all.at(-1) ?? first) + size], [first]);
    return new Blob([new Uint32Array([...header, ...offsets]), ...sizes.map((size) => new Uint8Array(size).fill(7))]);
}

describe('scan-input commands and steps', () => {
    it('happyPath_eachCommandInvokesItsViewerActionAndEscapeEmits', () => {
        const pickCentre = vi.fn(() => true);
        const deleteSelected = vi.fn(() => true);
        const rotateBy = vi.fn(() => true);
        const upright = vi.fn(() => false);
        const viewer = Object.assign(document.createElement('div'), { pickCentre, deleteSelected, rotateBy, upright });
        const escaped = vi.fn();
        viewer.addEventListener('hcm-escape', escaped);

        expect(COMMANDS['Enter']?.(viewer)).toBe(true);
        expect(COMMANDS['Delete']?.(viewer)).toBe(true);
        expect(COMMANDS['Backspace']?.(viewer)).toBe(true);
        expect(COMMANDS['Escape']?.(viewer)).toBe(true);
        expect(COMMANDS['r']?.(viewer)).toBe(true);
        expect(COMMANDS['R']?.(viewer)).toBe(true);
        expect(COMMANDS['n']?.(viewer)).toBe(false);

        expect(pickCentre).toHaveBeenCalledTimes(1);
        expect(deleteSelected).toHaveBeenCalledTimes(2);
        expect(escaped).toHaveBeenCalledTimes(1);
        expect(rotateBy).toHaveBeenNthCalledWith(1, TURN_STEP);
        expect(rotateBy).toHaveBeenNthCalledWith(2, -TURN_STEP);
        expect(upright).toHaveBeenCalledTimes(1);
        expect(ARROW_STEPS).toEqual({
            ArrowLeft: { x: -1, y: 0 },
            ArrowRight: { x: 1, y: 0 },
            ArrowUp: { x: 0, y: -1 },
            ArrowDown: { x: 0, y: 1 },
        });
    });
});

describe('followed and draggedView', () => {
    it('happyPath_followedKeepsExplicitAngleOrInheritsCurrentAngle', () => {
        const current = { scale: 2, offset: { x: 0, y: 0 }, angle: 1.2 };
        const camera: { readonly centre: { readonly x: number; readonly y: number }; readonly angle?: number } = {
            centre: { x: 1, y: 2 },
        };

        expect(followed({ ...camera, angle: 0 }, current)).toEqual({ centre: { x: 1, y: 2 }, angle: 0 });
        expect(followed(camera, current)).toEqual({ centre: { x: 1, y: 2 }, angle: 1.2 });
        expect(followed(camera, { scale: 1, offset: { x: 0, y: 0 } })).toEqual({
            centre: { x: 1, y: 2 },
            angle: undefined,
        });
        expect(followed(camera, null)).toEqual({ centre: { x: 1, y: 2 }, angle: undefined });
    });

    it('happyPath_draggedViewPansNormallyAndTurnsWhenTurningIsTrue', () => {
        const view = { scale: 1, offset: { x: 0, y: 0 } };
        const gesture: Gesture = { start: { x: 300, y: 120 }, view, marker: null, moved: true, last: { x: 300, y: 120 } };

        expect(draggedView(gesture, { x: 315, y: 130 }, PANE)).toEqual({ scale: 1, offset: { x: 15, y: 10 } });
        expect(draggedView({ ...gesture, turning: false }, { x: 290, y: 110 }, PANE)).toEqual({
            scale: 1,
            offset: { x: -10, y: -10 },
        });
        const turned = draggedView({ ...gesture, turning: true }, { x: 200, y: 220 }, PANE);
        expect(turned.angle).toBeCloseTo(Math.PI / 2, 9);
    });
});

describe('imageOf', () => {
    it('happyPath_callsLoadedOnceAValidImageLoads', async () => {
        const loaded = vi.fn();
        const url = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>';
        const image = imageOf(url, loaded);

        await vi.waitFor(() => {
            expect(loaded).toHaveBeenCalledWith(image);
        });
    });

    it('badPath_doesNotCallLoadedWhenImageFails', async () => {
        const loaded = vi.fn();
        const image = imageOf('data:image/png;base64,invalid', loaded);

        await new Promise<void>((resolve) => {
            image.addEventListener('error', () => {
                resolve();
            });
        });
        expect(loaded).not.toHaveBeenCalled();
    });
});

describe('DetailTiles', () => {
    it('happyPath_opensTilesReturnsSceneAndDropsCleanly', async () => {
        const holder = new DetailTiles();
        const view = { scale: 4, offset: { x: 0, y: 0 } };
        const pane = { width: 200, height: 100 };
        const changed = vi.fn();

        expect(holder.scene(view, pane, 0.25)).toBeNull();
        holder.load(null, changed);
        expect(changed).not.toHaveBeenCalled();

        holder.load({ file: tilesFile([1, 1, 1, 1, 1, 1]), scale: 1 }, changed);
        await vi.waitFor(() => {
            expect(holder.scene(view, pane, 0.25)).toEqual({ scale: 1, pieces: [] });
        });
        expect(changed).toHaveBeenCalled();

        holder.drop();
        expect(holder.scene(view, pane, 0.25)).toBeNull();
    });

    it('badPath_dropsReplacedOrUnreadableDetailsWithoutThrowing', async () => {
        const holder = new DetailTiles();
        const view = { scale: 4, offset: { x: 0, y: 0 } };
        const pane = { width: 200, height: 100 };
        const changed = vi.fn();
        const valid = (): { file: Blob; scale: number } => ({ file: tilesFile([1, 1, 1, 1, 1, 1]), scale: 1 });

        holder.load(valid(), changed);
        holder.load(valid(), changed);
        await vi.waitFor(() => {
            expect(holder.scene(view, pane, 0.25)).toEqual({ scale: 1, pieces: [] });
        });

        holder.load({ file: new Blob(['short']), scale: 1 }, changed);
        await vi.waitFor(() => {
            expect(holder.scene(view, pane, 0.25)).toBeNull();
        });

        holder.load(valid(), changed);
        holder.drop();
        await new Promise((resolve) => setTimeout(resolve, 30));
        expect(holder.scene(view, pane, 0.25)).toBeNull();

        const beforeReject = changed.mock.calls.length;
        const unreadable = {
            slice: (): Blob => ({ arrayBuffer: (): Promise<ArrayBuffer> => Promise.reject(new Error('unreadable')) }) as unknown as Blob,
        } as unknown as Blob;
        holder.load({ file: unreadable, scale: 1 }, changed);
        await new Promise((resolve) => setTimeout(resolve, 30));
        expect(changed).toHaveBeenCalledTimes(beforeReject);
        expect(holder.scene(view, pane, 0.25)).toBeNull();
    });
});
