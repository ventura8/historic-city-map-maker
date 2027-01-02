/**
 * The two documents a static export writes for its owner (M5, `docs/research/M5-interfaces.md` §5.1, §5.2), in English
 * only like all of the project's Markdown (the owner's rule of 2026-11-10; the exported page itself keeps its languages):
 * `README.md` (what is inside, how to serve it, the viewer token, the scans, then the kit's own README) and `RIGHTS.md`
 * (every photo licensed for this map only, and the Wikipedia articles with their licence and links). Names and titles are
 * the owner's plain text: whitespace is collapsed and Markdown's and HTML's special characters escaped, so a title can
 * never become a heading, a table column or markup in a renderer that shows the file.
 */
import type { Manifest, Photo, WikipediaArticle } from '@hcm/shared';

import type { ExportedWikipedia } from './wikipedia.js';

const MARKDOWN_SPECIAL = /[\\`*_[\]<>|#]/g;

/** One line of the owner's text, safe inside a Markdown heading, list item or table cell. */
export function markdownLine(value: string): string {
    return value
        .replace(/\s+/g, ' ')
        .trim()
        .replace(MARKDOWN_SPECIAL, (character) => `\\${character}`);
}

interface ReadmeInput {
    readonly manifest: Manifest;
    /** How many USGS scans are in `rasters/` (0: none were asked for, or none may travel). */
    readonly rasters: number;
    readonly kitReadme: string;
    readonly madeAt: Date;
    /** M31: the Wikipedia articles; null when they could not be read, undefined for a map without them. */
    readonly wikipedia?: ExportedWikipedia | undefined;
}

function day(at: Date): string {
    return at.toISOString().slice(0, 10);
}

/** What the archive holds of the Wikipedia articles (nothing for a map without them). */
function wikipediaLines(wikipedia: ExportedWikipedia | undefined): string[] {
    if (wikipedia === undefined) {
        return [];
    }
    return wikipedia === null
        ? [
              '- the Wikipedia articles are not included: their file could not be read. In the admin, open Settings → Wikipedia, press',
              '  Refresh now, wait a few minutes until the map is rebuilt, then export again;',
          ]
        : [
              '- `wikipedia.json` and `wikipedia/`: the Wikipedia articles of the map and their pictures, as they were on the day of the',
              '  export; `RIGHTS.md` has their licence and links;',
          ];
}

function preface(input: ReadmeInput, name: string): string {
    const scans =
        input.rasters > 0
            ? `- \`rasters/\`: the USGS scans of the historical layers (${String(input.rasters)}), in the public domain, as Cloud-Optimized GeoTIFFs.`
            : '- the USGS scans are not included (the export includes them only when asked).';
    return [
        `This archive holds everything the map ${name} needs to run on any static host, without Firebase:`,
        '',
        '- `index.html`: the map’s page;',
        '- `city.json`: the city’s data (places, photos, stories, historical layers);',
        '- `engine/`: the map engine, served from the same site;',
        '- `photos/`: the published photos;',
        '- `RIGHTS.md`: the photos published with permission for this map only;',
        ...wikipediaLines(input.wikipedia),
        scans,
        '',
        '1. Serve the folder from a web server (GitHub Pages, any static host or `npx serve`). Opened straight from the file',
        '   (`file://`), the page cannot read `city.json` and shows an error.',
        '2. The Mapbox token in `city.json` (`city.mapbox.publicToken`) is restricted to the original site’s address. For',
        '   another address, create a public token (`pk.`) of your own in your Mapbox account and replace it.',
        '3. The historical layers stay references to their tiles; a layer uploaded as a GeoTIFF does not export its scan, because',
        '   its rights are not known.',
        '4. The photos in `RIGHTS.md` may not be republished elsewhere without their rights holders’ consent.',
    ].join('\n');
}

/** `README.md`: the export's preface, then the starter kit's README as it is. */
export function exportReadme(input: ReadmeInput): string {
    const name = markdownLine(input.manifest.city.name.en);
    return [`# ${name}: static export (${day(input.madeAt)})`, '', preface(input, name), '', '---', '', input.kitReadme.trimEnd(), ''].join(
        '\n',
    );
}

function rightsRow(photo: Photo): string {
    const title = markdownLine(photo.title.en ?? photo.title.ro);
    const holder = markdownLine(photo.rightsHolder ?? photo.author ?? '—');
    return `| \`${photo.id}\` | ${title} | ${holder} | ${photo.license} |`;
}

function articleRows(article: WikipediaArticle): string[] {
    return [article.versions.ro, article.versions.en].flatMap((version) =>
        version === undefined ? [] : [`- ${markdownLine(version.title)}: <${new URL(version.url).href}>`],
    );
}

/** The Wikipedia articles' credit: the licence of their texts and a link to each one, which names its authors. */
function wikipediaRights(articles: readonly WikipediaArticle[]): string {
    return [
        '',
        '## Wikipedia',
        '',
        'The article texts in `wikipedia.json` are the first sentences of the Wikipedia articles below, by their authors, under',
        'CC BY-SA 4.0 (<https://creativecommons.org/licenses/by-sa/4.0/>). Keep this credit and the links when you share them, and',
        'share changed texts under the same licence. Each picture in `wikipedia/` has its own free licence and author: open the',
        'article and click the picture to see them.',
        '',
        ...articles.flatMap(articleRows),
        '',
    ].join('\n');
}

/** `RIGHTS.md`: the photos licensed for this map only (none: it says so), then the Wikipedia articles' credit when they travel. */
export function rightsDocument(city: Manifest['city']['name'], photos: readonly Photo[], articles?: readonly WikipediaArticle[]): string {
    return photoRights(city, photos) + (articles === undefined ? '' : wikipediaRights(articles));
}

function photoRights(city: Manifest['city']['name'], photos: readonly Photo[]): string {
    const head = [
        '# Rights',
        '',
        `The photos below are published with their rights holders’ permission for the map ${markdownLine(city.en)} only.`,
        'Do not republish them elsewhere without their consent.',
        '',
    ];
    if (photos.length === 0) {
        return [...head, 'No photo has this restriction.', ''].join('\n');
    }
    return [...head, '| Photo | Title | Rights holder | Licence |', '| --- | --- | --- | --- |', ...photos.map(rightsRow), ''].join('\n');
}
