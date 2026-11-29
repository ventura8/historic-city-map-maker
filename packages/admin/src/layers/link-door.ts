/**
 * The Link dialog's door (behaviour A15): its state and calls (`linker.ts`, with the address checks of `link.ts`) are a lazy
 * chunk of their own, fetched the first time the dialog opens (`lazy-part.ts`), as its element is (`hcm-link-dialog`).
 */
import { lazyPart } from '../content/lazy-part.js';
import type { ContentServices } from '../content/services.js';
import type { LinkState } from './linker.js';
import type { LayersIntents } from './state.js';

export type LinkIntents = Pick<LayersIntents, 'openLink' | 'editLink' | 'closeLink' | 'submitLink' | 'checkLink'>;

export function linkDoor(services: ContentServices, changed: (state: LinkState | null) => void): LinkIntents {
    const linker = lazyPart(async () => new (await import('./linker.js')).LayerLinker(services, changed), services);
    return {
        openLink: () => {
            linker.open((part) => {
                part.open();
            });
        },
        editLink: (patch) => {
            linker.loaded()?.edit(patch);
        },
        closeLink: () => {
            linker.closed();
            linker.loaded()?.close();
        },
        submitLink: () => linker.loaded()?.submit() ?? Promise.resolve(null),
        checkLink: () => linker.loaded()?.check() ?? Promise.resolve(),
    };
}
