// Find a place on the georeferencer's map: the map's own geocoder within its bounds, and the map taken there
// (S-A16-HAPPY-GEOREF-PLACE-SEARCH, S-A16-BAD-GEOREF-PLACE-SEARCH-NONE).
import { createLogger } from '@hcm/shared';
import { FakeMap } from '@hcm/test-support/fake-map';
import { describe, expect, it, vi } from 'vitest';

import { GeorefMap } from '../../src/georef/georef-map.js';
import type { AdminMapFactory, AdminMapHandle } from '../../src/map/factory.js';
import { createMapPreview } from '../../src/map/preview.js';
import { host } from '../imagery/maps.js';
import { fakeFrames } from '../map/support.js';

const FRAME = {
    bounds: [
        [25.9, 44.3],
        [26.3, 44.6],
    ] as const,
    view: { center: [26.1, 44.45] as const, zoom: 13, bearing: 0 },
};

function georefMap(handle: AdminMapHandle | null): { map: GeorefMap; port: FakeMap | null } {
    const maps: AdminMapFactory = {
        create: () => Promise.resolve(handle === null ? { ok: false, reason: 'no-token' } : { ok: true, map: handle }),
    };
    const map = new GeorefMap({
        ...{ maps, locale: () => 'ro', log: createLogger('place-search-test') },
        ...{ status: () => undefined, clicked: () => undefined, moved: () => undefined, selected: () => undefined },
        ...{ viewed: () => undefined, shown: () => undefined },
    });
    map.attach(host());
    map.setFrame(FRAME);
    return { map, port: handle === null ? null : (handle.port as FakeMap) };
}

async function settle(): Promise<void> {
    for (let round = 0; round < 10; round += 1) {
        await Promise.resolve();
    }
}

describe('Find a place on the georeferencer map', () => {
    it('happyPath_theMapsGeocoderAnswersAndThePlaceIsShown @S-A16-HAPPY-GEOREF-PLACE-SEARCH', async () => {
        const port = new FakeMap();
        const places = vi
            .fn<NonNullable<AdminMapHandle['places']>>()
            .mockResolvedValue([{ id: 'p1', title: 'Piața Unirii', subtitle: 'București', center: [26.1027, 44.4268] }]);
        const handle: AdminMapHandle = {
            port,
            preview: createMapPreview(port, fakeFrames()),
            draw: () => new Promise(() => undefined),
            destroy: () => undefined,
            places,
        };
        const { map } = georefMap(handle);
        await settle();
        const signal = new AbortController().signal;
        expect(await map.places('Unirii', signal)).toHaveLength(1);
        expect(places).toHaveBeenCalledWith('Unirii', signal);
        map.goTo([26.1027, 44.4268]);
        expect(port.view.center).toEqual([26.1027, 44.4268]);
        expect(port.view.zoom).toBe(16);
    });

    it('badPath_withoutAMapTheSearchIsRefusedAndGoingNowhereDoesNothing @S-A16-BAD-GEOREF-PLACE-SEARCH-NONE', async () => {
        const { map } = georefMap(null);
        await settle();
        await expect(map.places('Unirii', new AbortController().signal)).rejects.toThrow('no map');
        expect(() => {
            map.goTo([26.1, 44.4]);
        }).not.toThrow();
    });
});
