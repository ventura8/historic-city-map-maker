/**
 * A press the modal date menu's scrim took, passed on to the timeline under it (the owner's report, 2026-12-08: with a
 * year's menu open, the first click on another year only closed the menu, a second one was needed to select it). The
 * dock calls it once the menu is closed and the frame is no longer inert, still within the press's task, so the
 * timeline gets the press before its release. Only the timeline's dock takes it, not the year pill (a press on the pill
 * only closes the menu, as before) and not the map.
 */

/** The element at a point inside `element`'s shadow root, or null when it has none or it is the element itself. */
function innerAt(element: Element, x: number, y: number): Element | null {
    const inner = element.shadowRoot?.elementFromPoint(x, y) ?? null;
    return inner === element ? null : inner;
}

/** The deepest element at a point, through the open shadow roots under `root`. */
export function deepestAt(root: DocumentOrShadowRoot, x: number, y: number): Element | null {
    let element = root.elementFromPoint(x, y);
    let inner = element === null ? null : innerAt(element, x, y);
    while (inner !== null) {
        element = inner;
        inner = innerAt(element, x, y);
    }
    return element;
}

/** Sends `press` again as a `pointerdown` to what lies under it inside `within`; false when nothing there takes it. */
export function pressThrough(root: DocumentOrShadowRoot, within: Element, press: PointerEvent): boolean {
    const top = root.elementFromPoint(press.clientX, press.clientY);
    const target = within.contains(top) ? deepestAt(root, press.clientX, press.clientY) : null;
    if (target === null) {
        return false;
    }
    if (target.closest('[data-year-pill]') !== null) {
        return false;
    }
    const { clientX, clientY, screenX, screenY, button, buttons, pointerId, pointerType, isPrimary } = press;
    const init = { clientX, clientY, screenX, screenY, button, buttons, pointerId, pointerType, isPrimary };
    target.dispatchEvent(new PointerEvent('pointerdown', { ...init, bubbles: true, cancelable: true, composed: true }));
    return true;
}

/** The dock's part: the press goes to the timeline's dock of the viewer `host`, if the press was over it. */
export function passToTimeline(host: HTMLElement, press: PointerEvent): boolean {
    const root = host.shadowRoot;
    const dock = root?.querySelector('.dock.timeline') ?? null;
    return root !== null && dock !== null && pressThrough(root, dock, press);
}
