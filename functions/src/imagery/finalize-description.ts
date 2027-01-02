import {
    DEM_ATTRIBUTION,
    LANDSAT_ATTRIBUTION,
    USGS_ATTRIBUTION,
    creditLine,
    isLandsatDataset,
    isSpotDataset,
    SPOT_ATTRIBUTION,
    type UsgsDataset,
    type LayerDoc,
    type LayerVersionDoc,
} from '@hcm/shared';

/** A file name or label that says it shows a plan or a map (else an aerial photograph). */
const MAP_OPACITY = 0.85;
/**
 * Words of a drawn map in an upload's name (live 2026-11-22: "Împărțirea administrativă a Bucureștilor" and a 1935 systematisation
 * plan were listed as aerial photos). Matched without diacritics, at a word's start.
 */
const MAP_WORDS = /(?:^|[^a-z])(?:plan|hart|harta|map|carte|atlas|impartire|impartirea|administrativ|sistematizare|cadastr|topograf)/u;
/** Words of a photo from above: an upload so named stays aerial (or satellite) rather than a map. */
const AERIAL_WORDS = /(?:^|[^a-z])(?:aerian|aerial|ortofoto|orthophoto|foto|photo|satelit|satellite)/u;

/** Lower case, without diacritics, so "Împărțirea" reads "impartirea". */
function plainName(name: string): string {
    return name.normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase();
}

/** An upload's own file name, else the version's label. */
function nameOf(version: LayerVersionDoc): string {
    return version.source?.kind === 'upload' ? (version.source.originalName ?? version.label.ro) : version.label.ro;
}

/** A USGS frame is a satellite layer; M20: an archive series is a map (`docs/research/M20-import-local.md` §9). */
function knownKindOf(version: LayerVersionDoc): LayerDoc['kind'] | undefined {
    if (version.source?.kind === 'usgs' || version.sensor !== undefined) {
        return 'satellite';
    }
    return version.origin === 'archive' ? 'map' : undefined;
}

export function kindOf(version: LayerVersionDoc): LayerDoc['kind'] {
    if (version.origin === 'sentinel') {
        return 'satellite';
    }
    return knownKindOf(version) ?? uploadKindOf(plainName(nameOf(version)));
}

/** An upload is a drawn map unless its name says it is a photo from above (live 2026-11-22: maps were listed as photos). */
function uploadKindOf(name: string): LayerDoc['kind'] {
    if (MAP_WORDS.test(name)) {
        return 'map';
    }
    return AERIAL_WORDS.test(name) ? 'aerial' : 'map';
}

/** M20 (§9): a drawn map starts at 0.85, so the streets beneath it show; every other layer at 1. */
export function opacityOf(version: LayerVersionDoc): number {
    return version.origin === 'archive' ? MAP_OPACITY : 1;
}

/**
 * USGS's courtesy credit for a frame or a join of frames, an upload's own name until the admin writes one, nothing for an
 * archive scan without rights (a scanned map is never a USGS frame); a frame fitted over terrain adds the DEM's notice (M15).
 */
export function attributionOf(version: LayerVersionDoc): string | undefined {
    // M20 (docs/research/M20-import-local.md §7): an archive series credits its author, title, year, licence and the scan's source.
    if (version.origin === 'sentinel') {
        return `Contains modified Copernicus Sentinel data ${String(version.year)}`;
    }
    return version.rights === undefined ? ownAttribution(version) : creditLine(version.rights, version.label.ro);
}

function ownAttribution(version: LayerVersionDoc): string | undefined {
    const own = baseCredit(version);
    if (own === undefined || version.georef?.terrain === undefined) {
        return own;
    }
    return `${own}; ${DEM_ATTRIBUTION}`.slice(0, 500);
}

/** LESSONS 2026-11-22: only a USGS frame (or a join of them) carries USGS's text; an archive scan or local import carries none. */
function baseCredit(version: LayerVersionDoc): string | undefined {
    const kind = sourceKindOf(version);
    if (kind === 'upload') {
        return nameOf(version).slice(0, 500);
    }
    return USGS_KINDS.has(kind) && joinsUsgs(version) ? usgsCredit(version) : undefined;
}

/** A join credits USGS only when its parts are USGS scenes (they carry a `dataset`); a join of archive maps never does. */
function joinsUsgs(version: LayerVersionDoc): boolean {
    const source = version.source;
    return source?.kind !== 'join' || source.parts.some((part) => part.dataset !== undefined);
}

/** A rendition without a source of its own (crop, re-georeference) counts as a USGS frame only when it has a camera. */
function sourceKindOf(version: LayerVersionDoc): string {
    if (version.source !== undefined) {
        return version.source.kind;
    }
    return version.sensor === undefined ? 'none' : 'usgs';
}

/** The sources whose tiles are USGS frames: one frame, or one date's frames joined (M8). */
const USGS_KINDS: ReadonlySet<string> = new Set(['usgs', 'join']);

function landsatCredit(dataset: UsgsDataset): string {
    return isLandsatDataset(dataset) ? LANDSAT_ATTRIBUTION : USGS_ATTRIBUTION;
}

/** M25: a Landsat scene credits NASA and USGS as they ask; a declassified frame USGS EROS; M32: a SPOT scene CNES, with its licence. */
function usgsCredit(version: LayerVersionDoc): string {
    const dataset = version.source?.kind === 'usgs' ? version.source.dataset : undefined;
    if (dataset === undefined) {
        return USGS_ATTRIBUTION;
    }
    return isSpotDataset(dataset) ? SPOT_ATTRIBUTION : landsatCredit(dataset);
}
