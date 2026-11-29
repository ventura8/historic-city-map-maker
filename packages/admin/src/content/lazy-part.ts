/**
 * A part of an editor area in a lazy chunk of its own (the layers' Link dialog `linker`; the Imagery area's GeoTIFF upload
 * `upload`, the order card's actions `order-actions` and Join with… `archive-join`): fetched on the part's first use, so the
 * area's chunk stays within its budget (`scripts/ci/check_bundle_budget.py`). Before the part arrives nothing of it is open, so
 * editing, sending and closing it do nothing; a close before it arrives wins over an open; a chunk that does not arrive is said
 * in the snackbar, and the next use fetches it again. Once the part is here, its door calls it at once, as before the split.
 */
import type { ContentServices } from './services.js';

export interface LazyPart<T> {
    /** The part once its chunk arrived, else null. */
    loaded(): T | null;
    /** The part, fetched on the first use; null when its chunk did not arrive or a close came meanwhile. */
    use(): Promise<T | null>;
    /** `then` with the part: at once once it arrived, else after `use` when there is one. */
    open(then: (part: T) => void): void;
    /** Counts a close, so a use still waiting for its chunk gets nothing. */
    closed(): void;
}

export function lazyPart<T>(load: () => Promise<T>, services: Pick<ContentServices, 'notify'>): LazyPart<T> {
    let loading: Promise<T> | null = null;
    let part: T | null = null;
    let closes = 0;
    const use = async (): Promise<T | null> => {
        const before = closes;
        try {
            loading ??= load();
            part = await loading;
        } catch {
            loading = null;
            services.notify({ key: 'adminShell.page.failed' });
            return null;
        }
        return before === closes ? part : null;
    };
    return {
        loaded: () => part,
        use,
        open: (then) => {
            if (part !== null) {
                then(part);
                return;
            }
            void use().then((arrived) => {
                if (arrived !== null) {
                    then(arrived);
                }
            });
        },
        closed: () => {
            closes += 1;
        },
    };
}
