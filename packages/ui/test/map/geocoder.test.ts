import { describe, expect, it, vi } from 'vitest';

import { mapboxGeocoder } from '../../src/map/geocoder.js';

describe('Mapbox geocoder', () => {
    it('requests temporary results within the city and maps the response', async () => {
        const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
            new Response(
                JSON.stringify({
                    features: [
                        { id: 'one', geometry: { coordinates: [26, 44] }, properties: { name: 'Street', full_address: 'Street, City' } },
                    ],
                }),
            ),
        );
        const signal = new AbortController().signal;
        const results = await mapboxGeocoder(fetcher).search({
            query: 'street',
            bounds: [
                [25, 43],
                [27, 45],
            ],
            locale: 'en',
            token: 'test-public-token',
            signal,
        });
        const [url, init] = fetcher.mock.calls[0] as [URL, RequestInit];
        expect(url.origin + url.pathname).toBe('https://api.mapbox.com/search/searchbox/v1/forward');
        expect(Object.fromEntries(url.searchParams)).toEqual({
            q: 'street',
            access_token: 'test-public-token',
            bbox: '25,43,27,45',
            language: 'en',
            types: 'poi,address,street,place,neighborhood',
            limit: '8',
        });
        expect(init.signal).toBe(signal);
        expect(results).toEqual([{ id: 'one', title: 'Street', subtitle: 'Street, City', center: [26, 44] }]);
    });

    it('returns only selectable places and converts text coordinates before selection', async () => {
        const features = [null, [], [26], [' ', 44], [null, 44], ['east', 44], [26, 91], [181, 44], ['26.1027', '44.4268']].map(
            (coordinates) => ({ geometry: { coordinates }, properties: { name: 'Unirii' } }),
        );
        const results = await mapboxGeocoder(() => Promise.resolve(Response.json({ features }))).search({
            query: 'Unirii',
            bounds: [
                [25, 43],
                [27, 45],
            ],
            locale: 'ro',
            token: 'test-public-token',
            signal: new AbortController().signal,
        });
        expect(results.map((place) => place.center)).toEqual([[26.1027, 44.4268]]);
    });

    it('rejects failed requests and falls back to the formatted place or an empty subtitle', async () => {
        const fetcher = vi.fn<typeof fetch>();
        const request = {
            query: 'abc',
            bounds: [
                [25, 43],
                [27, 45],
            ] as const,
            locale: 'ro' as const,
            token: 'test-public-token',
            signal: new AbortController().signal,
        };
        fetcher.mockResolvedValueOnce(new Response('', { status: 503 }));
        await expect(mapboxGeocoder(fetcher).search(request)).rejects.toThrow('Geocoding failed (503)');
        fetcher.mockResolvedValueOnce(
            new Response(
                JSON.stringify({
                    features: [
                        { id: 'a', geometry: { coordinates: [26, 44] }, properties: { name: 'A', place_formatted: 'City' } },
                        { id: 'b', geometry: { coordinates: [26, 44] }, properties: { name: 'B' } },
                        { geometry: { coordinates: [26, 44] }, properties: { name: 'C', mapbox_id: 'poi.c' } },
                        { geometry: { coordinates: [26, 44] }, properties: { name: 'D' } },
                    ],
                }),
            ),
        );
        const found = await mapboxGeocoder(fetcher).search(request);
        expect(found.map((result) => result.subtitle)).toEqual(['City', '', '', '']);
        // A Search Box feature carries its id as mapbox_id; one with neither falls back to its name.
        expect(found.map((result) => result.id)).toEqual(['a', 'b', 'poi.c', 'D']);
    });
});
