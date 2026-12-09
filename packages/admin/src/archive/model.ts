/**
 * M20's Import local files, the pure part (`docs/research/M20-import-local.md` §8): an archive's row in the Upload view, its
 * report as the page shows it, the owner's first edits of each series (only what the scan proposes to import, and only years a
 * layer can show), the request the one Import click sends, and each imported series' progress from its version and its job.
 */
import {
    imagerySettingsOf,
    mapThresholdM,
    yearSchema,
    type ArchiveDoc,
    type ArchiveReport,
    type ArchiveSeries,
    type CityDoc,
    type HelpItem,
    type ImageryArchiveImportRequest,
    type JobDoc,
    type JobStatus,
    type JobWaitReason,
    type LayerDoc,
    type LayerRights,
    type LayerVersionDoc,
    type LayerVersionState,
    type Rights,
} from '@hcm/shared';

import { isoOf } from '../content/list.js';
import type { ContentQuery, Stored } from '../content/services.js';

export interface ArchiveRow {
    readonly id: string;
    readonly name: string;
    readonly files: number;
    readonly bytes: number;
    readonly series: number;
    readonly imported: boolean;
}

export interface SeriesEdit {
    readonly include: boolean;
    readonly title: string;
    readonly year: string;
    readonly confirmedBy: string | null;
    /** True when the owner chose "Rights unclear — shown with credit" (`unclear`, `clear`, no permission granter). */
    readonly unclearRights?: boolean;
    /** The city's existing layer this series replaces (a sharper scan of the same map), or null for a new layer. */
    readonly replaces: string | null;
}

/** One of the city's layers a series may replace: its id, its label and year as the owner reads them. */
export interface LayerChoice {
    readonly id: string;
    readonly label: string;
    readonly year: number;
    /** Its recorded licence, or null when the layer has no rights yet (a replacement then still asks for them). */
    readonly licence: LayerRights['licence'] | null;
    /** Its credit as the owner reads it (author, then source), or null when it names neither. */
    readonly credit: string | null;
}

export interface SeriesProgress {
    readonly versionId: string | null;
    readonly state: LayerVersionState | null;
    readonly jobStatus: JobStatus | null;
    readonly waitReason: JobWaitReason | null;
    readonly step: string | null;
    readonly progress: number | null;
    readonly help: Pick<HelpItem, 'reason' | 'note'> | null;
    readonly errorM: number | null;
    readonly thresholdM: number | null;
}

export function rowOf(doc: Stored<ArchiveDoc>): ArchiveRow {
    const { name, fileCount, bytes, series, jobs } = doc.data;
    return { id: doc.id, name, files: fileCount, bytes, series: series.length, imported: jobs !== undefined };
}

/** The report's skipped files by reason, most first. */
export function skippedOf(archive: ArchiveDoc): (readonly [string, number])[] {
    return Object.entries(archive.skipped).sort((a, b) => b[1] - a[1]);
}

/** A layer can show the year (1500–2100): a series dated earlier waits for a typed year. */
function yearShown(text: string): boolean {
    return /^\d{4}$/.test(text.trim()) && yearSchema.safeParse(Number(text)).success;
}

/** The year label of a series the scan could not date: this year stands in, and the server refuses it until the owner types one. */
const UNDATED = '?';

/** The first edit of a series: imported when the scan proposes it and a layer can show its year (an undated one waits for it). */
function firstEdit(series: ArchiveSeries): SeriesEdit {
    const year = series.yearLabel === UNDATED ? '' : String(series.year);
    return { include: series.action === 'import' && yearShown(year), title: series.title, year, confirmedBy: null, replaces: null };
}

/** A series' edit: the owner's, else the first; never chosen again once its job exists (`imagery.archiveImport` refuses it). */
function editOf(series: ArchiveSeries, kept: SeriesEdit | undefined, imported: boolean): SeriesEdit {
    const edit = kept ?? firstEdit(series);
    return imported ? { ...edit, include: false } : edit;
}

/**
 * The edits of a newly read report, keeping those the owner already made. A series the record names is imported; one it no longer
 * names (its version deleted to start it over) is the owner's to choose again.
 */
export function editsOf(archive: ArchiveDoc, kept: Readonly<Record<string, SeriesEdit>>): Record<string, SeriesEdit> {
    const jobs = archive.jobs ?? {};
    return Object.fromEntries(
        archive.series.map((series) => [series.seriesId, editOf(series, kept[series.seriesId], series.seriesId in jobs)]),
    );
}

/** The rights the owner confirmed: unclear (shown with credit) or a permission from whom they typed, clear to publish. */
function rightsOf(series: ArchiveSeries, edit: SeriesEdit): Rights | undefined {
    if (edit.unclearRights === true) {
        return { ...series.rights, licence: 'unclear', state: 'clear' };
    }
    if (edit.confirmedBy === null) {
        return undefined;
    }
    return { ...series.rights, licence: 'permission', state: 'clear', confirmedBy: edit.confirmedBy };
}

/** The year the request sends: one the owner changed, and always one they typed for an undated series. */
function yearSent(series: ArchiveSeries, edit: SeriesEdit): { year?: number } {
    const kept = Number(edit.year) === series.year && series.yearLabel !== UNDATED;
    return kept ? {} : { year: Number(edit.year) };
}

/**
 * The layer a series replaces, when it is one of the city's (§8.9): its year, credit and rights carry over, so the series sends
 * neither a year nor, when the layer has rights, a confirmation (2026-12-02).
 */
function replacedOf(edit: SeriesEdit, layers: readonly LayerChoice[]): LayerChoice | undefined {
    return edit.replaces === null ? undefined : layers.find((layer) => layer.id === edit.replaces);
}

/** A new layer, or a replaced one with no recorded rights: the owner's confirmation is still sent. */
function asksRights(replaced: LayerChoice | undefined): boolean {
    return replaced === undefined || replaced.licence === null;
}

/** The year and rights the request sends: none for a replacement (the layer's), the rights only when the layer has none. */
function ownFields(series: ArchiveSeries, edit: SeriesEdit, replaced: LayerChoice | undefined): Pick<Choice, 'year' | 'rights'> {
    const rights = asksRights(replaced) ? rightsOf(series, edit) : undefined;
    return { ...(replaced === undefined ? yearSent(series, edit) : {}), ...(rights === undefined ? {} : { rights }) };
}

type Choice = ImageryArchiveImportRequest['series'][number];

/** One series as the request sends it: only what the owner changed. */
function choiceOf(series: ArchiveSeries, edit: SeriesEdit, layers: readonly LayerChoice[]): Choice {
    const title = edit.title.trim();
    return {
        seriesId: series.seriesId,
        include: true,
        ...(title !== '' && title !== series.title ? { title } : {}),
        ...ownFields(series, edit, replacedOf(edit, layers)),
        ...(edit.replaces === null ? {} : { replaces: edit.replaces }),
    };
}

/** A kept series is ready: it replaces a layer (whose year it takes), or a layer can show its typed year. */
function editReady(edit: SeriesEdit, layers: readonly LayerChoice[]): boolean {
    return replacedOf(edit, layers) !== undefined || yearShown(edit.year);
}

/** The series to import, or null when none is chosen or a chosen one's year cannot be shown. */
export function choicesOf(
    archive: ArchiveDoc,
    edits: Readonly<Record<string, SeriesEdit>>,
    layers: readonly LayerChoice[] = [],
): ImageryArchiveImportRequest['series'] | null {
    const chosen = archive.series.flatMap((series) => {
        const edit = edits[series.seriesId];
        return edit?.include === true ? [{ series, edit }] : [];
    });
    if (chosen.length === 0 || chosen.some(({ edit }) => !editReady(edit, layers))) {
        return null;
    }
    return chosen.map(({ series, edit }) => choiceOf(series, edit, layers));
}

/** The worker's import page on this computer, with the city's latitude (the scan's ground resolution). */
/** The city's latitude (its centre, else its bounds' middle) for the scan's ground scale; null before the city is read. */
export function latitudeOf(city: CityDoc | undefined): number | null {
    return city === undefined ? null : (city.center?.lat ?? (city.bounds.south + city.bounds.north) / 2);
}

export function importUrlOf(port: number, city: CityDoc | undefined): string {
    const page = `http://127.0.0.1:${String(port)}/import`;
    const lat = latitudeOf(city);
    return lat === null ? page : `${page}?lat=${lat.toFixed(4)}`;
}

const NO_PROGRESS: SeriesProgress = {
    ...{ versionId: null, state: null, jobStatus: null, waitReason: null, step: null, progress: null },
    ...{ help: null, errorM: null, thresholdM: null },
};

function seriesOfVersion(version: LayerVersionDoc): string | null {
    const source = version.source;
    return source?.kind === 'archive' ? source.seriesId : null;
}

function seriesOfJob(job: JobDoc): string | null {
    const seriesId = (job.params as Readonly<Record<string, unknown>>)['seriesId'];
    return typeof seriesId === 'string' ? seriesId : null;
}

/** The placement's error and the threshold its scale earns (§5), or nulls when nothing was measured. */
function measuredOf(report: ArchiveReport | undefined, city: CityDoc | undefined): Pick<SeriesProgress, 'errorM' | 'thresholdM'> {
    if (report === undefined) {
        return { errorM: null, thresholdM: null };
    }
    const settings = imagerySettingsOf(city?.imagery);
    const thresholdM = mapThresholdM(settings.rmseThresholdM, report.scaleDenominator, settings.mapThresholdMaxM);
    return { errorM: report.checkpointRmseM ?? null, thresholdM: thresholdM ?? null };
}

/** What the version says: its state, why it waits, its error and the threshold its scale earns. */
function fromVersion(doc: Stored<LayerVersionDoc>, city: CityDoc | undefined): Partial<SeriesProgress> {
    const help = doc.data.help;
    return {
        versionId: doc.id,
        state: doc.data.state,
        help: help === undefined ? null : { reason: help.reason, note: help.note },
        ...measuredOf(doc.data.archive, city),
    };
}

function fromJob(doc: Stored<JobDoc>): Partial<SeriesProgress> {
    const job = doc.data;
    return { jobStatus: job.status, waitReason: job.waitReason ?? null, step: job.step ?? null, progress: job.progress ?? null };
}

/** A layer's licence and credit (author, then source) as the list shows them; nulls for a layer without rights. */
function rightsChoiceOf(rights: LayerDoc['rights']): Pick<LayerChoice, 'licence' | 'credit'> {
    if (rights === undefined) {
        return { licence: null, credit: null };
    }
    const credit = [rights.author, rights.source?.label].filter((part) => part !== undefined).join(', ');
    return { licence: rights.licence, credit: credit === '' ? null : credit };
}

/**
 * A layer as the Replace existing layer list shows it: its English label for an admin who reads English, else its Romanian one. Its
 * credit is the one the map shows (`attribution`, which a replacement keeps), else its rights' author and source (2026-12-03: a
 * layer credited only in `attribution` read "credit none named").
 */
export function layerChoiceOf(doc: Stored<LayerDoc>, locale: string): LayerChoice {
    const { label, year, rights, attribution } = doc.data;
    return { id: doc.id, label: (locale === 'en' ? label.en : undefined) ?? label.ro, year, ...creditChoiceOf(rights, attribution) };
}

/** The licence, and the credit the map shows: a non-blank `attribution`, else the rights' author and source. */
function creditChoiceOf(rights: LayerDoc['rights'], attribution: string | undefined): Pick<LayerChoice, 'licence' | 'credit'> {
    const fromRights = rightsChoiceOf(rights);
    return attribution === undefined || attribution.trim() === '' ? fromRights : { ...fromRights, credit: attribution };
}

/** Each imported series' progress, by series id, from the archive's versions and jobs. */
export function progressOf(
    versions: readonly Stored<LayerVersionDoc>[],
    jobs: readonly Stored<JobDoc>[],
    city: CityDoc | undefined,
): Record<string, SeriesProgress> {
    const progress: Record<string, SeriesProgress> = {};
    const merge = (seriesId: string | null, part: Partial<SeriesProgress>): void => {
        if (seriesId !== null) {
            progress[seriesId] = { ...(progress[seriesId] ?? NO_PROGRESS), ...part };
        }
    };
    for (const job of jobs) {
        merge(seriesOfJob(job.data), fromJob(job));
    }
    for (const version of versions) {
        merge(seriesOfVersion(version.data), fromVersion(version, city));
    }
    return progress;
}

/**
 * An imported archive's jobs as a live query: `jobs.params` is exempt from indexing, so `params.archiveId` cannot be asked in
 * production (LESSONS 867, 868). Its jobs were made after its scan: the jobs since `scannedAt` (indexed), keyed by that time; null
 * before the archive is read or imported.
 */
export function jobsQueryOf(archive: ArchiveDoc | undefined): { readonly key: string; readonly query: ContentQuery } | null {
    if (archive?.jobs === undefined) {
        return null;
    }
    return { key: isoOf(archive.scannedAt), query: { where: [['createdAt', '>=', archive.scannedAt]], orderBy: [['createdAt', 'asc']] } };
}

/** The jobs the archive's record names, of the jobs since its scan. */
export function jobsOfArchive<T extends { readonly id: string }>(jobs: readonly T[], archive: ArchiveDoc | undefined): T[] {
    const ids = new Set(Object.values(archive?.jobs ?? {}));
    return jobs.filter((job) => ids.has(job.id));
}
