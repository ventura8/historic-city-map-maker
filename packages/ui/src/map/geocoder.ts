/**
 * Display-only forward geocoding (the viewer's search and the georeferencer's Find a place); callers own debounce, cancellation and
 * result lifetime.
 */
import type { BBox, LngLat, ViewerLocale } from '@hcm/shared';

export interface GeocodedPlace {
    readonly id: string;
    readonly title: string;
    readonly subtitle: string;
    readonly center: LngLat;
}

interface GeocodingQuery {
    readonly query: string;
    readonly bounds: BBox;
    readonly locale: ViewerLocale;
    readonly token: string;
    readonly signal: AbortSignal;
}

export interface GeocoderPort {
    search(query: GeocodingQuery): Promise<readonly GeocodedPlace[]>;
}

interface Feature {
    readonly id?: string;
    readonly geometry: { readonly coordinates: LngLat };
    readonly properties: {
        readonly name: string;
        readonly mapbox_id?: string;
        readonly full_address?: string;
        readonly place_formatted?: string;
    };
}

/**
 * Landmarks as well as streets (the owner, 2026-12-02): Geocoding v6 has no points of interest, so "Muzeul Național Cotroceni"
 * came back as Șoseaua Cotroceni and a church as its street. The Search Box API's forward search finds museums, churches and
 * palaces by name beside addresses, streets, places and neighbourhoods.
 */
const GEOCODER_URL = 'https://api.mapbox.com/search/searchbox/v1/forward';
const GEOCODER_TYPES = 'poi,address,street,place,neighborhood';

/** Mapbox Search Box forward adapter. Responses are temporary and must not be persisted. */
export function mapboxGeocoder(fetcher: (url: URL, init: { signal: AbortSignal }) => Promise<Response>): GeocoderPort {
    return {
        async search(request) {
            const url = new URL(GEOCODER_URL);
            url.search = new URLSearchParams({
                q: request.query,
                access_token: request.token,
                bbox: request.bounds.flat().join(','),
                language: request.locale,
                types: GEOCODER_TYPES,
                limit: '8',
            }).toString();
            const response = await fetcher(url, { signal: request.signal });
            if (!response.ok) {
                throw new Error(`Geocoding failed (${String(response.status)})`);
            }
            const body = (await response.json()) as { readonly features: readonly Feature[] };
            return body.features.map((feature) => ({
                id: feature.properties.mapbox_id ?? feature.id ?? feature.properties.name,
                title: feature.properties.name,
                subtitle: feature.properties.full_address ?? feature.properties.place_formatted ?? '',
                center: feature.geometry.coordinates,
            }));
        },
    };
}
