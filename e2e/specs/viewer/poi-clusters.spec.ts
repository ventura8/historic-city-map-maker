import { siteManifestData, type Json } from '../../fixtures/manifest.js';
import type { Rgb } from '../../fixtures/world.js';
import { expectColourAt, mapFacts, renderedFeatureIds, renderedPoints, screenPointOf, type LngLat } from '../../support/map.js';
import { expect, test } from '../../support/test.js';
import { engineEvents, openViewer, serveManifest } from '../../support/viewer.js';

/**
 * A category's nearby points cluster as the photos do (behaviour V24, 2026-11-22). The places and photos of these specs
 * stand in an empty corner of the city, kilometres from the fixture's own, so each cluster holds only what the spec put there.
 */

const VIEW = '14/44.37000/25.97000';
const PLACES_AT: LngLat = [25.97, 44.37];
/** 300 m north of the places: another cluster, clear of theirs at zoom 14. */
const PHOTOS_AT: LngLat = [25.97, 44.3727];
const CLUSTER_LAYER = 'hcm-poi-cladiri-cluster';
const CATEGORY_COLOUR: Rgb = [0x8b, 0x5e, 0x3c];
const PLACE_IDS = ['grup-a', 'grup-b', 'grup-c'];

function place(id: string, geometry: Json): Json {
    return { id, category: 'cladiri', geometry, title: { ro: id }, links: [] };
}

/** Three places about 30 m apart: one disc up to zoom 15, three pins from zoom 16. */
function nearbyPlaces(): Json[] {
    const [lng, lat] = PLACES_AT;
    return PLACE_IDS.map((id, index) => place(id, { type: 'Point', coordinates: [lng + (index - 1) * 0.00038, lat] }));
}

/** A line and an area of the same category, drawn across the three places. */
function shapesOverThem(): Json[] {
    const [lng, lat] = PLACES_AT;
    const ring = [
        [lng - 0.002, lat - 0.001],
        [lng + 0.002, lat - 0.001],
        [lng + 0.002, lat + 0.001],
        [lng - 0.002, lat + 0.001],
        [lng - 0.002, lat - 0.001],
    ];
    return [
        place('grup-arie', { type: 'Polygon', coordinates: [ring] }),
        place('grup-linie', { type: 'LineString', coordinates: [ring[0], ring[2]] }),
    ];
}

function clusterManifest(places: readonly Json[]): Json {
    const manifest = siteManifestData();
    manifest['pois'] = [...(manifest['pois'] as Json[]), ...places];
    return manifest;
}

/** Moves the fixture's first two photos 120 m apart: one cluster at zoom 14, two markers from zoom 15. Returns their ids. */
function movePhotosTogether(manifest: Json): string[] {
    const [lng, lat] = PHOTOS_AT;
    const pair = (manifest['photos'] as Json[]).slice(0, 2);
    pair.forEach((photo, index) => {
        photo['location'] = { lng: lng + index * 0.0015, lat };
    });
    return pair.map((photo) => String(photo['id']));
}

test(
    'Nearby places of a category show as one disc with their count, and a click on it zooms in until each has its pin',
    { tag: '@S-V24-HAPPY-CLUSTER' },
    async ({ page, lang }) => {
        await serveManifest(page, clusterManifest(nearbyPlaces()));
        await openViewer(page, { lang, hash: VIEW });
        await expect.poll(async () => (await renderedPoints(page, CLUSTER_LAYER)).length).toBe(1);
        const [cluster] = await renderedPoints(page, CLUSTER_LAYER);
        expect(cluster?.properties['point_count']).toBe(3);
        const at = await screenPointOf(page, cluster?.lngLat ?? PLACES_AT);
        await expectColourAt(page, { x: at.x, y: at.y + 11 }, CATEGORY_COLOUR, 'the disc in the category colour', { radius: 1 });
        // The count itself is drawn on the disc, in its own layer.
        await expect.poll(async () => (await renderedPoints(page, `${CLUSTER_LAYER}-count`)).length).toBe(1);

        await page.mouse.click(at.x, at.y);

        await expect.poll(() => renderedFeatureIds(page, 'hcm-poi-cladiri-symbol')).toEqual(PLACE_IDS);
        await expect.poll(() => renderedPoints(page, CLUSTER_LAYER)).toEqual([]);
        expect((await mapFacts(page)).zoom).toBeGreaterThan(15);
        // A cluster is not a place: nothing opened.
        expect(await engineEvents(page, 'hcm-poi-open')).toEqual([]);
    },
);

test(
    "A line and an area stay drawn outside the places' cluster, and a photo cluster's click parts the photos only",
    { tag: '@S-V24-BAD-CLUSTER-NOT-SHAPES' },
    async ({ page, lang }) => {
        const manifest = clusterManifest([...nearbyPlaces(), ...shapesOverThem()]);
        const photoIds = movePhotosTogether(manifest);
        await serveManifest(page, manifest);
        await openViewer(page, { lang, hash: VIEW });
        await expect.poll(() => renderedFeatureIds(page, 'hcm-poi-cladiri-')).toEqual(['cluster', 'grup-arie', 'grup-linie']);
        const [places] = await renderedPoints(page, CLUSTER_LAYER);
        expect(places?.properties['point_count']).toBe(3);

        const [photos] = await renderedPoints(page, 'hcm-photos-cluster');
        expect(photos?.properties['point_count']).toBe(2);
        const at = await screenPointOf(page, photos?.lngLat ?? PHOTOS_AT);
        await page.mouse.click(at.x, at.y);

        // The photos part at zoom 15, where the places still are one disc: their own source gave the zoom.
        await expect.poll(() => renderedFeatureIds(page, 'hcm-photos-marker')).toEqual([...photoIds].sort((a, b) => a.localeCompare(b)));
        await expect.poll(async () => (await mapFacts(page)).moving).toBe(false);
        expect((await mapFacts(page)).zoom).toBeLessThan(15.9);
        const still = await renderedPoints(page, CLUSTER_LAYER);
        expect(still.map((disc) => disc.properties['point_count'])).toEqual([3]);
    },
);
