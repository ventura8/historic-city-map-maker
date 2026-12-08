/**
 * Put back this version (lesson 889): the reader of the layer's live version (`live-version.ts`) as a chunk of its own, fetched the
 * first time a superseded version opens, so the Imagery chunk keeps its room.
 */
import type { ContentServices } from '../content/services.js';
import type { LiveVersion } from './live-version.js';
import type { VersionView } from './version-view.js';

export class LiveFollow {
    readonly #services: ContentServices;
    readonly #changed: () => void;
    #reader: LiveVersion | null = null;
    #asked = false;

    constructor(services: ContentServices, changed: () => void) {
        this.#services = services;
        this.#changed = changed;
    }

    /** Follows `version`'s layer once the reader is loaded; the first superseded version asks for it. */
    follow(version: VersionView | undefined): void {
        if (version?.state === 'superseded' && !this.#asked) {
            this.#asked = true;
            void import('./live-version.js').then(({ LiveVersion: Reader }) => {
                this.#reader = new Reader(this.#services, this.#changed);
                this.#changed();
            });
        }
        this.#reader?.follow(version);
    }

    view(): VersionView | null {
        return this.#reader?.view() ?? null;
    }

    stop(): void {
        this.#reader?.stop();
    }
}
