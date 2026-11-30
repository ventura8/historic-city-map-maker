/** The year pill's gamepad (`pill-gamepad.ts`): the D-pad, A and the left stick read as the keys they stand for. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PillGamepad } from '../../src/viewer/pill-gamepad.js';

interface Pad {
    mapping: string;
    buttons: { pressed: boolean }[];
    axes: number[];
}

function pad(axes: number[] = [], pressed: readonly number[] = [], mapping = 'standard'): Pad {
    return { mapping, axes, buttons: Array.from({ length: 16 }, (_, index) => ({ pressed: pressed.includes(index) })) };
}

function polling(current: { pad: Pad | null }): string[] {
    vi.spyOn(navigator, 'getGamepads').mockImplementation(() => [current.pad as unknown as Gamepad | null]);
    const keys: string[] = [];
    new PillGamepad((key) => keys.push(key)).start();
    return keys;
}

describe('PillGamepad', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        Reflect.deleteProperty(navigator, 'gamepadInputEmulation');
    });

    it.each([
        { axes: [-0.9, 0.1], key: 'ArrowLeft' },
        { axes: [0.9, -0.1], key: 'ArrowRight' },
        { axes: [0.1, -0.9], key: 'ArrowUp' },
        { axes: [-0.1, 0.9], key: 'ArrowDown' },
    ])('happyPath_theStickPushedTo $axes reads as $key', ({ axes, key }) => {
        const keys = polling({ pad: pad(axes) });
        vi.advanceTimersToNextFrame();
        expect(keys).toEqual([key]);
    });

    it('happyPath_aHeldDirectionRepeatsAfter400msThenEvery150msAndAHeldAOnce', () => {
        const current = { pad: pad([], [13]) as Pad | null };
        const keys = polling(current);
        vi.advanceTimersByTime(390);
        expect(keys).toEqual(['ArrowDown']);
        vi.advanceTimersByTime(30);
        expect(keys).toEqual(['ArrowDown', 'ArrowDown']);
        vi.advanceTimersByTime(160);
        expect(keys).toEqual(['ArrowDown', 'ArrowDown', 'ArrowDown']);

        current.pad = pad([], [0]);
        vi.advanceTimersByTime(1000);
        expect(keys.slice(3), 'A does not repeat while held').toEqual(['Enter']);
    });

    it('badPath_onePressAcrossSlowFramesIsOneStepAndAHoldStillRepeatsInFramesThatSawIt', () => {
        vi.useRealTimers();
        const frames: FrameRequestCallback[] = [];
        vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => frames.push(callback));
        const current = { pad: pad([], [15]) as Pad | null };
        const keys = polling(current);
        const frame = (now: number): void => {
            frames.shift()?.(now);
        };
        frame(0);
        frame(450);
        frame(900);
        expect(keys, 'three frames 450 ms apart are one press').toEqual(['ArrowRight']);

        current.pad = pad();
        frame(1350);
        current.pad = pad([], [15]);
        Array.from({ length: 10 }, (_, index) => 1400 + index * 450).forEach(frame);
        expect(keys, 'a hold of ten slow frames repeats once its counted time reaches 400 ms').toEqual([
            'ArrowRight',
            'ArrowRight',
            'ArrowRight',
        ]);
    });

    it('badPath_aStickInsideItsDeadZoneANonStandardPadAndNoPadSendNothing', () => {
        const current = { pad: pad([0.3, -0.4]) as Pad | null };
        const keys = polling(current);
        vi.advanceTimersByTime(100);
        current.pad = pad([], [12], 'xinput');
        vi.advanceTimersByTime(100);
        current.pad = null;
        vi.advanceTimersByTime(100);
        expect(keys).toEqual([]);
    });

    it('badPath_underTheXboxKeyboardEmulationTheButtonsAreLeftToTheKeyboard', () => {
        Object.defineProperty(navigator, 'gamepadInputEmulation', { value: 'keyboard', configurable: true });
        const keys = polling({ pad: pad([0, 0], [0, 12]) });
        vi.advanceTimersByTime(100);
        expect(keys).toEqual([]);
    });

    it('badPath_stopEndsThePolling', () => {
        vi.spyOn(navigator, 'getGamepads').mockReturnValue([pad([], [14]) as unknown as Gamepad]);
        const keys: string[] = [];
        const gamepad = new PillGamepad((key) => keys.push(key));
        gamepad.start();
        gamepad.stop();
        vi.advanceTimersByTime(100);
        expect(keys).toEqual([]);
    });
});
