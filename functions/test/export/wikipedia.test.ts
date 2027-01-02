/**
 * The Wikipedia overlay in a static export (`functions/src/export/wikipedia.ts`, M31 §6): the published file and its
 * pictures travel with the licence and every link in RIGHTS.md; a file that cannot be read leaves the overlay out, says
 * so in the README, the record and the log, and never fails the export.
 */
import {
    STORAGE_PATHS,
    WIKIPEDIA_ATTRIBUTION,
    validateManifest,
    wikipediaFileSchema,
    type Manifest,
    type WikipediaFile,
} from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { buildExport } from '../../src/export/build.js';
import { UpstreamError } from '../../src/ports/errors.js';
import { zipTexts } from './unzip.js';
import { CITY, exportWorld, publish, publishedManifest, readExport, seedCity, seedExport, type ExportWorld } from './world.js';

const EXPORT = 'x-20261102-1';
const TASK = { cityId: CITY, exportId: EXPORT };
const GENERATED_AT = '2026-11-01T08:00:00.000Z';
const FILE_PATH = STORAGE_PATHS.wikipediaFile(CITY);

const FILE: WikipediaFile = {
    version: 1,
    generatedAt: GENERATED_AT,
    attribution: WIKIPEDIA_ATTRIBUTION,
    articles: [
        {
            id: 'ro-1',
            lng: 26.09,
            lat: 44.44,
            versions: {
                ro: { title: 'Ateneul [Român]', extract: 'Sală de concerte.', url: 'https://ro.wikipedia.org/wiki/Ateneul_Rom%C3%A2n' },
                en: { title: 'Romanian Athenaeum', extract: 'A concert hall.', url: 'https://en.wikipedia.org/wiki/Romanian_Athenaeum' },
            },
            thumb: 'wikipedia/ro-1.png',
        },
        {
            id: 'en-2',
            lng: 26.1,
            lat: 44.43,
            versions: { en: { title: 'Old Court', extract: '', url: 'https://en.wikipedia.org/wiki/Curtea_Veche_(Bucharest)' } },
            thumb: 'wikipedia/en-2.jpg',
        },
    ],
};

function withOverlay(): Manifest {
    const category = { label: { ro: 'X', en: 'X' }, icon: 'info', color: '#3c4043', defaultOpacity: 1, defaultVisible: false } as const;
    const result = validateManifest({
        ...publishedManifest(),
        poiCategories: [
            { ...category, id: 'biserici' },
            { ...category, id: 'wikipedia', attribution: WIKIPEDIA_ATTRIBUTION },
        ],
        wikipedia: { file: 'wikipedia.json', count: 2, generatedAt: GENERATED_AT },
    });
    if (!result.ok) {
        throw new Error(JSON.stringify(result.issues));
    }
    return result.value;
}

/** A queued export of a city whose map has the overlay; `file` is what the public bucket holds (undefined: nothing). */
async function overlayWorld(file: unknown): Promise<ExportWorld> {
    const world = exportWorld();
    await seedCity(world);
    publish(world, withOverlay());
    if (file !== undefined) {
        world.blobs.put('public', FILE_PATH, new TextEncoder().encode(typeof file === 'string' ? file : JSON.stringify(file)));
    }
    world.blobs.put('public', STORAGE_PATHS.wikipediaThumb(CITY, 'wikipedia/ro-1.png'), new TextEncoder().encode('png:ro-1'));
    await seedExport(world, EXPORT);
    return world;
}

function filesOf(world: ExportWorld): Readonly<Record<string, string>> {
    return zipTexts(Buffer.from(world.blobs.object('private', STORAGE_PATHS.cityExport(CITY, EXPORT))?.bytes ?? []));
}

function cityOf(files: Readonly<Record<string, string>>): Manifest {
    return JSON.parse(String(files['city.json'])) as Manifest;
}

describe('export.build and the Wikipedia overlay', () => {
    it('happyPath_theArticlesTravelWithTheirPicturesCreditAndLinks @S-A53-HAPPY-WIKIPEDIA', async () => {
        const world = await overlayWorld(FILE);

        await expect(buildExport(world, TASK)).resolves.toBe('ready');

        const files = filesOf(world);
        const carried = wikipediaFileSchema.parse(JSON.parse(String(files['wikipedia.json'])));
        expect(carried.attribution).toBe(WIKIPEDIA_ATTRIBUTION);
        expect(carried.articles.map((article) => article.versions)).toEqual(FILE.articles.map((article) => article.versions));
        // en-2's picture is gone from the bucket: the article travels without it instead of failing the archive.
        expect(carried.articles.map((article) => article.thumb)).toEqual(['wikipedia/ro-1.png', undefined]);
        expect(files['wikipedia/ro-1.png']).toBe('png:ro-1');
        expect(Object.keys(files)).not.toContain('wikipedia/en-2.jpg');
        expect(cityOf(files).wikipedia).toEqual(withOverlay().wikipedia);
        expect(cityOf(files).poiCategories?.map((category) => category.id)).toEqual(['biserici', 'wikipedia']);
        expect(files['RIGHTS.md']).toContain('CC BY-SA 4.0 (<https://creativecommons.org/licenses/by-sa/4.0/>)');
        expect(files['RIGHTS.md']).toContain('- Ateneul \\[Român\\]: <https://ro.wikipedia.org/wiki/Ateneul_Rom%C3%A2n>');
        expect(files['RIGHTS.md']).toContain('- Romanian Athenaeum: <https://en.wikipedia.org/wiki/Romanian_Athenaeum>');
        expect(files['RIGHTS.md']).toContain('- Old Court: <https://en.wikipedia.org/wiki/Curtea_Veche_(Bucharest)>');
        expect(files['README.md']).toContain('- `wikipedia.json` and `wikipedia/`: the Wikipedia articles of the map');
        expect((await readExport(world, EXPORT))?.counts?.wikipedia).toBe(2);
    });

    it('happyPath_aMapWithoutTheOverlaySaysNothingOfIt', async () => {
        const world = exportWorld();
        await seedCity(world);
        publish(world);
        await seedExport(world, EXPORT);

        await buildExport(world, TASK);

        const files = filesOf(world);
        expect(`${String(files['README.md'])}${String(files['RIGHTS.md'])}`).not.toContain('ikipedia');
        expect(Object.keys((await readExport(world, EXPORT))?.counts ?? {})).not.toContain('wikipedia');
    });

    it.each([
        ['missing', undefined, 'notFound'],
        ['not JSON', '<html>', 'invalidFile'],
        ['refused by the schema', { ...FILE, version: 2 }, 'invalidFile'],
    ])('badPath_aFile_%s_leavesTheOverlayOutAndSaysSo @S-A53-BAD-WIKIPEDIA-UNREAD', async (_case, file, reason) => {
        const world = await overlayWorld(file);

        await expect(buildExport(world, TASK)).resolves.toBe('ready');

        const files = filesOf(world);
        expect(Object.keys(files).filter((name) => name.startsWith('wikipedia'))).toEqual([]);
        expect(validateManifest(cityOf(files)).ok).toBe(true);
        expect(cityOf(files).wikipedia).toBeUndefined();
        expect(cityOf(files).poiCategories?.map((category) => category.id)).toEqual(['biserici']);
        expect(files['README.md']).toContain('the Wikipedia articles are not included: their file could not be read.');
        // Refresh now only asks for a build: the file is back once that build ends, so an export at once would miss it again.
        expect(files['README.md']).toContain('Refresh now, wait a few minutes until the map is rebuilt, then export again;');
        expect(files['RIGHTS.md']).not.toContain('Wikipedia');
        expect((await readExport(world, EXPORT))?.counts?.wikipedia).toBe(0);
        expect(world.recording.records).toContainEqual(
            expect.objectContaining({
                message: 'export goes without the wikipedia articles',
                data: expect.objectContaining({ cityId: CITY, reason }) as unknown,
            }),
        );
    });

    it('badPath_aBucketThatDoesNotAnswerLeavesTheOverlayOut @S-A53-BAD-WIKIPEDIA-UNREAD', async () => {
        const world = await overlayWorld(FILE);
        const list = () => Promise.reject(new UpstreamError('cloud-storage', 'unavailable', { status: 503 }));

        await expect(buildExport({ ...world, blobs: { ...world.blobs, list } }, TASK)).resolves.toBe('ready');

        expect((await readExport(world, EXPORT))?.counts?.wikipedia).toBe(0);
    });
});
