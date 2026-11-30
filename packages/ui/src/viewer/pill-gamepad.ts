import { connectedPads } from './gamepad/pads.js';

const BUTTONS = new Map([
    [0, 'Enter'],
    [12, 'ArrowUp'],
    [13, 'ArrowDown'],
    [14, 'ArrowLeft'],
    [15, 'ArrowRight'],
]);

function stickKey(pad: Gamepad): string | undefined {
    const [x = 0, y = 0] = pad.axes;
    if (Math.max(Math.abs(x), Math.abs(y)) < 0.55) {
        return undefined;
    }
    return directionKey(x, y);
}

function directionKey(x: number, y: number): string {
    if (Math.abs(x) > Math.abs(y)) {
        return x < 0 ? 'ArrowLeft' : 'ArrowRight';
    }
    return y < 0 ? 'ArrowUp' : 'ArrowDown';
}

function padKey(pad: Gamepad): string | undefined {
    const emulation = navigator as Partial<Record<'gamepadInputEmulation', string>>;
    if (emulation.gamepadInputEmulation !== 'keyboard') {
        for (const [button, key] of BUTTONS) {
            if (pad.buttons[button]?.pressed) {
                return key;
            }
        }
    }
    return stickKey(pad);
}

/** The longest stretch of one frame a hold counts: a slow frame (a busy computer) never turns one press into a repeat. */
const MAX_FRAME_MS = 50;
const FIRST_REPEAT_MS = 400;
const REPEAT_MS = 150;

/**
 * The pill's own loop while it has the focus. A held direction repeats after 400 ms, then every 150 ms, counted only in
 * frames that saw it down, each at most 50 ms: under slow frames a press still reads as one step (lesson 845).
 */
export class PillGamepad {
    #frame = 0;
    #last: string | undefined;
    #then = 0;
    #held = 0;
    #due = 0;

    constructor(private readonly press: (key: string) => void) {}

    start(): void {
        this.stop();
        this.#frame = requestAnimationFrame(this.#tick);
    }

    stop(): void {
        cancelAnimationFrame(this.#frame);
        this.#last = undefined;
    }

    readonly #tick = (now: number): void => {
        this.#frame = requestAnimationFrame(this.#tick);
        const pad = connectedPads(window).find((candidate) => candidate.mapping === 'standard');
        const key = pad && padKey(pad);
        if (key !== undefined && key === this.#last) {
            this.#held += Math.min(now - this.#then, MAX_FRAME_MS);
            this.#repeat(key);
        } else if (key !== undefined) {
            this.#held = 0;
            this.#due = FIRST_REPEAT_MS;
            this.press(key);
        }
        this.#last = key;
        this.#then = now;
    };

    #repeat(key: string): void {
        if (key !== 'Enter' && this.#held >= this.#due) {
            this.#due = this.#held + REPEAT_MS;
            this.press(key);
        }
    }
}
