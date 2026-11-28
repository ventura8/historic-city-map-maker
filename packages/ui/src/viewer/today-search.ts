import type { BBox, LngLat, ViewerLocale } from '@hcm/shared';

interface Query {
    readonly query: string;
    readonly bounds: BBox;
    readonly locale: ViewerLocale;
    readonly token: string;
    readonly signal: AbortSignal;
}

export interface TodayPlace {
    readonly id: string;
    readonly title: string;
    readonly subtitle: string;
    readonly center: LngLat;
}

export interface TodayGeocoder {
    search(request: Query): Promise<readonly TodayPlace[]>;
}

/** Only the current query may update the dropdown, even when a response races with cancellation. */
export class TodaySearch {
    #timer?: number;
    #request?: AbortController;

    cancel(): void {
        window.clearTimeout(this.#timer);
        this.#request?.abort();
    }

    schedule(
        geocoder: TodayGeocoder,
        query: Omit<Query, 'signal'>,
        finish: (places: readonly TodayPlace[], failed: boolean) => void,
    ): void {
        this.cancel();
        const request = new AbortController();
        this.#request = request;
        const publish = (places: readonly TodayPlace[], failed: boolean): void => {
            if (!request.signal.aborted) {
                finish(places, failed);
            }
        };
        this.#timer = window.setTimeout(() => {
            void geocoder.search({ ...query, signal: request.signal }).then(
                (places) => {
                    publish(places, false);
                },
                () => {
                    publish([], true);
                },
            );
        }, 300);
    }
}
