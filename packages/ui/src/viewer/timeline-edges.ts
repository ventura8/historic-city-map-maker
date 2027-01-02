/**
 * The scroll hint of a scrolling timeline (the owner, 2026-11-14: "a clear scroll hint"): each edge with years hidden
 * beyond it fades and carries a button that scrolls one page that way and names the furthest year it hides. Lying, the
 * start is the first stop (left, right to left the right); standing, the start is the top, where today, the last stop, is.
 * The stops are oldest first, today last (the owner, 2026-12-01): the first stop's side holds the earlier years, named
 * back to the oldest ("Earlier years, back to 1847"); the last stop's side the later ones up to today. The words follow
 * the years, not the side, so either order is named right. A button is a 48 px target, wider for a long word, in the Tab order. Also here: which lying labels are left out because their neighbour's would touch
 * them (`crowdedLabels`): at the fixed 40 px gap a four-digit year always fits, a long "today" may not.
 */
import { translate, type ViewerLocale } from '@hcm/shared';
import { html, nothing, type TemplateResult } from 'lit';

import type { TimelineStop } from './timeline-model.js';

export interface Edges {
    readonly start: boolean;
    readonly end: boolean;
}

export type Edge = keyof Edges;

/** The least room between two shown labels, in px. */
const LABEL_ROOM_PX = 4;
/** The least a page scroll moves, in px (one year's gap). */
const PAGE_MIN_PX = 40;

/** The edges of a scroller with more content beyond them: its scroll's start and end (right to left the offset is negative). */
export function edgesBeyond(scroller: HTMLElement, vertical: boolean): Edges {
    const along = vertical ? scroller.scrollTop : Math.abs(scroller.scrollLeft);
    const extent = vertical ? scroller.scrollHeight - scroller.clientHeight : scroller.scrollWidth - scroller.clientWidth;
    return { start: along > 1, end: along < extent - 1 };
}

/** The least of the card an edge's button covers along the timeline (px); a long word makes a lying one wider. */
export const EDGE_PX = 48;
/** How far past its button an edge's zone reaches: 4 px more for the pill's 48 px target. */
const ZONE_PAST_PX = 4;

/** A box's edges, as a DOMRect gives them. */
export interface EdgeBox {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
}

/**
 * The edges whose button may show: none over the selected pill. Scrolled to lie in an edge's zone, the pill is the year
 * in hand and the button steps aside (it hid the pill and cut its target to 44 px on a 568 px phone, the tour 2026-11-24);
 * the visitor still scrolls on, and the button comes back once the pill leaves its zone.
 */
export function clearOfPill(
    edges: Edges,
    pill: EdgeBox | null,
    card: EdgeBox,
    way: { readonly vertical: boolean; readonly rtl: boolean; readonly covers: Readonly<Record<Edge, number>> },
): Edges {
    if (pill === null) {
        return edges;
    }
    const turned = !way.vertical && way.rtl;
    const { start, end } = way.covers;
    const ends = nearEnds(pill, card, way.vertical, turned ? [end, start] : [start, end]);
    return turned ? withoutNear(edges, ends[1], ends[0]) : withoutNear(edges, ends[0], ends[1]);
}

/**
 * Whether the pill lies in the first and in the last edge's zone (top and bottom standing, left and right lying): it
 * overlaps the zone, not scrolled past the card beyond it.
 */
function nearEnds(pill: EdgeBox, card: EdgeBox, vertical: boolean, [first, last]: readonly [number, number]): readonly [boolean, boolean] {
    const [low, high, from, to] = vertical
        ? [pill.top, pill.bottom, card.top, card.bottom]
        : [pill.left, pill.right, card.left, card.right];
    return [high > from && low < from + first + ZONE_PAST_PX, low < to && high > to - last - ZONE_PAST_PX];
}

function withoutNear(edges: Edges, start: boolean, end: boolean): Edges {
    return { start: edges.start && !start, end: edges.end && !end };
}

export interface PageWay {
    readonly vertical: boolean;
    readonly rtl: boolean;
    readonly reduced: boolean;
    /** What a page keeps of the card (px): the parts the edge buttons and their fades cover. */
    readonly covered: number;
}

/** -1 towards the scroll's start, 1 towards its end, in scroll offsets (lying right to left, the start is the larger offset). */
function direction(edge: Edge, way: PageWay): number {
    const turned = way.rtl && !way.vertical;
    return (edge === 'start') === turned ? 1 : -1;
}

/** Scrolls `scroller` one page towards `edge`: its visible length less what the edge buttons cover; smooth unless reduced motion. */
export function pageTowards(scroller: HTMLElement, edge: Edge, way: PageWay): void {
    const visible = way.vertical ? scroller.clientHeight : scroller.clientWidth;
    const page = direction(edge, way) * Math.max(PAGE_MIN_PX, visible - way.covered);
    const behavior: ScrollBehavior = way.reduced ? 'instant' : 'smooth';
    scroller.scrollBy(way.vertical ? { top: page, behavior } : { left: page, behavior });
}

/**
 * The indices of the labels left out so that none touches another, the labels `gap` px apart with these widths. Today
 * (the last) is kept first, then each earlier one that keeps `LABEL_ROOM_PX` from the last one kept.
 */
export function crowdedLabels(widths: readonly number[], gap: number): ReadonlySet<number> {
    const crowded = new Set<number>();
    let edge = Infinity;
    for (let at = widths.length - 1; at >= 0; at -= 1) {
        const half = (widths[at] ?? 0) / 2;
        const centre = at * gap;
        if (centre + half + LABEL_ROOM_PX <= edge) {
            edge = centre - half;
        } else {
            crowded.add(at);
        }
    }
    return crowded;
}

/** Whether two sets hold the same indices. */
export function sameSet(first: ReadonlySet<number>, second: ReadonlySet<number>): boolean {
    return first.size === second.size && [...first].every((at) => second.has(at));
}

export interface EdgeView {
    readonly edges: Edges;
    readonly stops: readonly TimelineStop[];
    readonly vertical: boolean;
    readonly locale: ViewerLocale;
    readonly collapsed: boolean;
    readonly onPage: (edge: Edge) => void;
}

/** What an edge's button names: whether the years beyond it are the earlier ones, and the stop it names. */
interface EdgeName {
    readonly earlier: boolean;
    readonly stop: TimelineStop;
}

/**
 * The years beyond `edge` and the stop to name: lying, the first stop's side is the start; standing, the last stop's (today)
 * is the top. The side whose end year is the older holds the earlier years (with one year, the first stop's side, today
 * being last), named by that oldest year; the other side is named by its furthest stop (today, or the newest year).
 */
function edgeName(stops: readonly TimelineStop[], edge: Edge, vertical: boolean): EdgeName {
    const towardsFirst = (edge === 'start') !== vertical;
    const { here, there, furthest } = sideOf(stops, towardsFirst);
    const earlier = here === there ? towardsFirst : Number(here) < Number(there);
    return { earlier, stop: (earlier ? here : furthest) ?? null };
}

interface EdgeSide {
    readonly here: number | undefined;
    readonly there: number | undefined;
    readonly furthest: TimelineStop | undefined;
}

/** The end year on the side beyond an edge, the one on the other side, and the stop furthest beyond it. */
function sideOf(stops: readonly TimelineStop[], towardsFirst: boolean): EdgeSide {
    const years = stops.filter((stop) => stop !== null);
    const [first, last] = [years[0], years.at(-1)];
    return towardsFirst ? { here: first, there: last, furthest: stops[0] } : { here: last, there: first, furthest: stops.at(-1) };
}

function icon(edge: Edge, vertical: boolean): string {
    if (vertical) {
        return edge === 'start' ? 'expand_less' : 'expand_more';
    }
    return edge === 'start' ? 'chevron_left' : 'chevron_right';
}

function yearText(stop: TimelineStop, locale: ViewerLocale): string {
    return stop === null ? translate(locale, 'timeline.present') : String(stop);
}

function edgeButton(view: EdgeView, edge: Edge): TemplateResult {
    const { earlier, stop } = edgeName(view.stops, edge, view.vertical);
    const year = yearText(stop, view.locale);
    const label = translate(view.locale, earlier ? 'timeline.earlier' : 'timeline.later', { year });
    return html`<button
        type="button"
        class="edge edge-${edge}"
        aria-label=${label}
        @click=${() => {
            view.onPage(edge);
        }}
    >
        <hcm-icon name=${icon(edge, view.vertical)}></hcm-icon><span class="edge-year" aria-hidden="true">${year}</span>
    </button>`;
}

function edgeIf(view: EdgeView, edge: Edge): TemplateResult | typeof nothing {
    return view.edges[edge] && !view.collapsed ? edgeButton(view, edge) : nothing;
}

/** The edge buttons of the edges with years beyond them; none on the collapsed pill. */
export function edgeButtons(view: EdgeView): TemplateResult {
    return html`${edgeIf(view, 'start')}${edgeIf(view, 'end')}`;
}
