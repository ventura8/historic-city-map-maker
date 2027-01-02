/**
 * Where `<hcm-date-menu>`'s box goes (`hcm-date-menu.ts`): the dates alone, or the dates and the year's opacity sliders
 * side by side (the owner, 2026-11-23). Beside the anchor, inside the viewer, above the strip of Mapbox's legal line, and
 * never taller than the room over a lying timeline. Px from the viewer's corner.
 */
import type { DatesOpenDetail } from './timeline-dates.js';

/** Px kept from the viewer's edges, and from the anchor. */
const EDGE = 8;
/** The strip at the foot of the map kept for Mapbox's logo and attribution (`--hcm-map-chrome`). */
const LEGAL_STRIP = 42;
/** The menu's width limits (M3 menus: 112 to 280 px). */
const MIN_WIDTH = 112;
export const MAX_WIDTH = 280;
/** The widest the dates and the sliders side by side may be: a 280 px menu, the gap and the 280 px sliders. */
export const PAIR_MAX_WIDTH = 2 * MAX_WIDTH + EDGE;
/** The least width of each of the two side by side: the slider's, and a date's whole words beside its checkbox ("septembrie"). */
const PAIR_COLUMN = 152;
/**
 * The narrowest the dates and the sliders side by side can be: two least columns and the gap (`date-menu-styles.ts`). Where the
 * room is narrower (beside a standing timeline on a phone under 404 px: 268 px of room at 360) the sliders go under the dates
 * (the owner, 2026-11-24: "Stack on very narrow phones"; DECISIONS-for-review.md §249). At the menu's own least 112 px a
 * 360 px phone broke the words in the middle ("2 augus/t 1980").
 */
const PAIR_MIN_WIDTH = PAIR_COLUMN + EDGE + PAIR_COLUMN;
/** The fewest px of height the pair keeps above a lying timeline (a short window scrolls its columns). */
const MIN_HEIGHT = 96;

type Box = DatesOpenDetail['anchor'];

/** The side of the timeline the menu opens on: above a lying one, past or before a standing one. */
export type Side = 'above' | 'end' | 'start';

/** Where the menu's corner goes in the viewer (px from its top-left): beside the anchor, moved back inside when it would leave. */
export function dateMenuOrigin(
    anchor: Box,
    menu: { readonly width: number; readonly height: number },
    room: { readonly width: number; readonly height: number },
    side: Side,
): { readonly x: number; readonly y: number } {
    const centreX = anchor.x + anchor.width / 2 - menu.width / 2;
    const centreY = anchor.y + anchor.height / 2 - menu.height / 2;
    const wanted = {
        above: { x: centreX, y: anchor.y - EDGE - menu.height },
        end: { x: anchor.x + anchor.width + EDGE, y: centreY },
        start: { x: anchor.x - EDGE - menu.width, y: centreY },
    }[side];
    const within = (at: number, length: number, end: number): number => Math.max(EDGE, Math.min(at, end - length));
    return { x: within(wanted.x, menu.width, room.width - EDGE), y: within(wanted.y, menu.height, room.height - LEGAL_STRIP) };
}

/** The widest the menu (with the sliders, the pair: `max`) may be (px) beside a standing timeline, or above a lying one. */
export function sideRoom(anchor: Box, width: number, side: Side, max = MAX_WIDTH): number {
    const room = { above: width, end: width - (anchor.x + anchor.width), start: anchor.x }[side] - 2 * EDGE;
    return Math.max(MIN_WIDTH, Math.min(max, room));
}

/** The tallest the pair may be (px): above a lying timeline, the room over the anchor; else the viewer above the legal strip. */
export function pairHeight(anchor: Box, height: number, side: Side): number {
    const room = side === 'above' ? anchor.y - 2 * EDGE : height - LEGAL_STRIP - EDGE;
    return Math.max(MIN_HEIGHT, room);
}

/**
 * Whether the sliders go under the dates: the room `sideRoom` leaves, with the 8 px it keeps from the viewer's far edge, is
 * narrower than the pair side by side. A 412 px phone (320 px of room) keeps them side by side, a 360 px one (268) stacks.
 */
export function pairStacks(room: number): boolean {
    return room + EDGE < PAIR_MIN_WIDTH;
}

/**
 * The width (px) left to a stacked pair `left` to `right` beside the controls on its far side (the map's buttons), for a pair
 * too tall to end above them: on a 393 x 659 px window it lost half its content. Null when none stands there, or when
 * that leaves less than a column (a 320 px phone, whose buttons stand in two columns: the pair's cards scroll).
 */
export function besideControls(
    pair: { readonly left: number; readonly right: number },
    controls: readonly Box[],
    side: Side,
): number | null {
    const free = controls
        .filter((box) => box.x < pair.right && box.x + box.width > pair.left)
        .map((box) => (side === 'start' ? pair.right - (box.x + box.width) : box.x - pair.left) - EDGE);
    const width = Math.min(...free);
    return free.length > 0 && width >= PAIR_COLUMN ? width : null;
}

/**
 * A stacked pair's height (px) placed at `top` over the columns `left` to `right`: it ends `EDGE` above the highest
 * control below it there (on a 320 px phone the map's buttons stood under the sliders), never under `MIN_HEIGHT`; null
 * when nothing lies below.
 */
export function stackedHeight(
    pair: { readonly left: number; readonly right: number; readonly top: number },
    below: readonly Box[],
): number | null {
    const tops = below
        .filter((box) => box.x < pair.right && box.x + box.width > pair.left && box.y > pair.top)
        .map((box) => box.y - EDGE - pair.top);
    return tops.length === 0 ? null : Math.max(MIN_HEIGHT, Math.min(...tops));
}
