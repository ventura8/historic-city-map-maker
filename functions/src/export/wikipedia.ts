/**
 * The Wikipedia overlay in a static export (`docs/research/M31-wikipedia.md` §6): the city's published `wikipedia.json`,
 * read from the public bucket beside the manifest and checked as the viewer checks it, with only the pictures that are
 * there. The file holds no hidden article and keeps each article's links and the CC BY-SA credit, so it travels as it is
 * served. A file that cannot be read never fails the export: the archive goes without the overlay and the owner is told.
 */
import { STORAGE_PATHS, WIKIPEDIA_THUMBS, validate, wikipediaFileSchema, type Manifest, type WikipediaFile } from '@hcm/shared';

import { omit } from '../api/objects.js';
import { UpstreamError } from '../ports/errors.js';
import type { Ports } from '../ports/index.js';

export type WikipediaExportDeps = Pick<Ports, 'blobs' | 'log'>;

/** The file to export; `null` when the published map has the overlay but its file cannot be read. */
export type ExportedWikipedia = WikipediaFile | null;

class InvalidWikipediaFile extends Error {
    override readonly name = 'InvalidWikipediaFile';
}

function checked(bytes: Uint8Array): WikipediaFile {
    const file = validate(wikipediaFileSchema, JSON.parse(new TextDecoder().decode(bytes)));
    if (!file.ok) {
        throw new InvalidWikipediaFile(`${String(file.issues.length)} issues`);
    }
    return file.value;
}

/** The file without the pictures the bucket no longer has (a missing one would fail the whole archive). */
async function withPresentThumbs(deps: WikipediaExportDeps, cityId: string, file: WikipediaFile): Promise<WikipediaFile> {
    const present = new Set(await deps.blobs.list('public', STORAGE_PATHS.wikipediaThumb(cityId, `${WIKIPEDIA_THUMBS}/`)));
    const articles = file.articles.map((article) =>
        article.thumb === undefined || present.has(STORAGE_PATHS.wikipediaThumb(cityId, article.thumb))
            ? article
            : omit(article, ['thumb']),
    );
    return { ...file, articles };
}

/** Why the file was left out, for the log. */
function reasonOf(error: unknown): string {
    return error instanceof UpstreamError ? error.failure : 'invalidFile';
}

/** The overlay's file of a published map, or undefined when the map has no overlay. */
export async function exportedWikipedia(
    deps: WikipediaExportDeps,
    cityId: string,
    manifest: Manifest,
): Promise<ExportedWikipedia | undefined> {
    if (manifest.wikipedia === undefined) {
        return undefined;
    }
    try {
        return await withPresentThumbs(deps, cityId, checked(await deps.blobs.read('public', STORAGE_PATHS.wikipediaFile(cityId))));
    } catch (error) {
        deps.log.warn('export goes without the wikipedia articles', { cityId, reason: reasonOf(error), error: String(error) });
        return null;
    }
}
