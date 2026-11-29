/**
 * What the Statistics view's numbers (`analytics-data.ts`) and Home's Visitors reports (`analytics-summary.ts`) share: GA4's
 * Data API, a report's request and rows, and one `batchRunReports` call that skips a report naming a measurement name the
 * property cannot use yet (`DECISIONS-for-review.md` §203, §238). A module of its own, so that `analytics-data` is the
 * dynamic import of the Statistics wiring alone and keeps its own chunk instead of joining `editor-shared`.
 */
import { at, list, records, stringAt } from './json.js';
import type { GoogleTransport } from './transport.js';

export const DATA_API = 'https://analyticsdata.googleapis.com/v1beta';
/** What a refusal names: the GA4 role the account needs on the property. */
export const VIEWER_ROLE = 'Viewer (Google Analytics)';

export type StatisticsDays = 7 | 28 | 90;

export interface NamedCount {
    readonly name: string;
    readonly count: number;
}

const CUSTOM_FIELD = /^(?:average|count)?[cC]ustomEvent:(\w+)$/;

/** The parameter of a custom field (`customEvent:step_id`, `averageCustomEvent:duration_ms`), else undefined. */
function parameterOf(field: string): string | undefined {
    return CUSTOM_FIELD.exec(field)?.[1];
}

/** The custom parameters of `fields`, each once. */
export function parametersOf(fields: readonly string[]): readonly string[] {
    return [...new Set(fields.map(parameterOf).filter((name): name is string => name !== undefined))];
}

type Filter = Readonly<Record<string, unknown>>;

export interface ReportSpec {
    readonly dimensions?: readonly string[];
    readonly metrics: readonly string[];
    readonly filter?: Filter;
    readonly limit?: number;
    readonly orderBy?: string;
}

export function eventIs(value: string): Filter {
    return { filter: { fieldName: 'eventName', stringFilter: { value } } };
}

export function eventIn(values: readonly string[]): Filter {
    return { filter: { fieldName: 'eventName', inListFilter: { values } } };
}

function requestOf(spec: ReportSpec, days: StatisticsDays): Readonly<Record<string, unknown>> {
    return {
        dateRanges: [{ startDate: `${String(days)}daysAgo`, endDate: 'today' }],
        dimensions: (spec.dimensions ?? []).map((name) => ({ name })),
        metrics: spec.metrics.map((name) => ({ name })),
        ...(spec.filter === undefined ? {} : { dimensionFilter: spec.filter }),
        ...(spec.orderBy === undefined ? {} : { orderBys: [{ metric: { metricName: spec.orderBy }, desc: true }] }),
        limit: spec.limit ?? 1000,
    };
}

/** One row of a report: its dimension values and its metric values as numbers. */
interface Row {
    readonly dims: readonly string[];
    readonly values: readonly number[];
}

export function rowsOf(report: unknown): readonly Row[] {
    return records(at(report, 'rows')).map((row) => ({
        dims: list(row['dimensionValues']).map((value) => stringAt(value, 'value') ?? ''),
        values: list(row['metricValues']).map((value) => Number(stringAt(value, 'value') ?? '0') || 0),
    }));
}

/** A row's dimension `index`, empty when absent. */
export function dim(row: Row, index: number): string {
    return row.dims[index] ?? '';
}

/** A row's metric `index`, zero when absent. */
export function num(row: Row, index: number): number {
    return row.values[index] ?? 0;
}

export function counts(report: unknown): readonly NamedCount[] {
    return rowsOf(report).map((row) => ({ name: dim(row, 0), count: num(row, 0) }));
}

export function fieldsOf(spec: ReportSpec): readonly string[] {
    return [...(spec.dimensions ?? []), ...spec.metrics];
}

/** One period's question: its days and the custom parameters the property's reports can use. */
export interface Ask {
    readonly days: StatisticsDays;
    readonly usable: ReadonlySet<string>;
}

/** The reports of `specs` in order; a report naming a parameter GA4 cannot use is not asked and reads as empty. */
export async function batch(
    transport: GoogleTransport,
    property: string,
    specs: readonly ReportSpec[],
    ask: Ask,
): Promise<readonly unknown[]> {
    const asks = (spec: ReportSpec): boolean => parametersOf(fieldsOf(spec)).every((name) => ask.usable.has(name));
    const asked = specs.filter(asks);
    const queue = asked.length === 0 ? [] : [...(await runReports(transport, property, asked, ask.days))];
    return specs.map((spec) => (asks(spec) ? queue.shift() : undefined) ?? {});
}

async function runReports(
    transport: GoogleTransport,
    property: string,
    specs: readonly ReportSpec[],
    days: StatisticsDays,
): Promise<readonly unknown[]> {
    const answer = await transport.call({
        operation: 'analytics-data.batchRunReports',
        method: 'POST',
        url: `${DATA_API}/${property}:batchRunReports`,
        body: { requests: specs.map((spec) => requestOf(spec, days)) },
        role: VIEWER_ROLE,
    });
    return list(at(answer, 'reports'));
}
