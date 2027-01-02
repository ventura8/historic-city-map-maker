/**
 * The Layers panel's collapsible sections (the owner, 2026-11-22): the pinned strip at the top, then Places (the
 * POI categories), then the historical maps, then (owner, 2026-11-22) the aerial and satellite photos (a layer whose manifest
 * `kind` is not `map`). Every section starts collapsed. Each section has a
 * header button with `aria-expanded` and a chevron; a collapsed body stays in the DOM but `hidden`, so it leaves the
 * accessibility tree and the Tab order. The state is remembered per viewer in localStorage, every access guarded: a
 * private window or blocked storage only loses the memory, never the panel.
 */
import { css, html, type TemplateResult } from 'lit';

/** `featured`: the list of the featured places, inside the pinned section. */
export type PanelSection = 'pinned' | 'featured' | 'places' | 'layers' | 'aerial';

export type SectionState = Readonly<Record<PanelSection, boolean>>;

export const DEFAULT_SECTIONS: SectionState = { pinned: false, featured: false, places: false, layers: false, aerial: false };

export const SECTIONS_STORAGE_KEY = 'hcm.layerPanel.sections';

function storage(): Storage | null {
    try {
        return globalThis.localStorage;
    } catch {
        return null;
    }
}

function readStored(): unknown {
    const raw = storage()?.getItem(SECTIONS_STORAGE_KEY) ?? null;
    return raw === null ? null : JSON.parse(raw);
}

/** One stored flag, or its default when it is missing or not a boolean. */
function flag(stored: Partial<Record<PanelSection, unknown>>, key: PanelSection): boolean {
    const value = stored[key];
    return typeof value === 'boolean' ? value : DEFAULT_SECTIONS[key];
}

/** The remembered state, or the defaults when nothing (or something unreadable) is stored. */
export function loadSections(): SectionState {
    try {
        const parsed = readStored();
        if (typeof parsed !== 'object' || parsed === null) {
            return DEFAULT_SECTIONS;
        }
        const stored = parsed as Partial<Record<PanelSection, unknown>>;
        return {
            pinned: flag(stored, 'pinned'),
            featured: flag(stored, 'featured'),
            places: flag(stored, 'places'),
            layers: flag(stored, 'layers'),
            aerial: flag(stored, 'aerial'),
        };
    } catch {
        return DEFAULT_SECTIONS;
    }
}

/** Remembers the state; a storage that refuses only loses the memory. */
export function saveSections(state: SectionState): void {
    try {
        storage()?.setItem(SECTIONS_STORAGE_KEY, JSON.stringify(state));
    } catch {
        // Storage full or blocked: the panel keeps working with the state in memory.
    }
}

export interface SectionView {
    readonly id: PanelSection;
    readonly label: string;
    readonly expanded: boolean;
    readonly onToggle: (id: PanelSection) => void;
}

/** One section: a header button (`aria-expanded`, chevron) and its body, `hidden` while collapsed. */
export function renderSection(view: SectionView, body: TemplateResult): TemplateResult {
    const bodyId = `section-${view.id}`;
    const onClick = (): void => {
        view.onToggle(view.id);
    };
    return html`<section class="section ${view.id}" data-section=${view.id}>
        <h3 class="section-heading">
            <button
                type="button"
                class="section-toggle interactive"
                aria-expanded=${String(view.expanded)}
                aria-controls=${bodyId}
                @click=${onClick}
            >
                <span class="section-label">${view.label}</span>
                <hcm-icon name=${view.expanded ? 'expand_less' : 'expand_more'}></hcm-icon>
            </button>
        </h3>
        <div class="section-body" id=${bodyId} ?hidden=${!view.expanded}>${body}</div>
    </section>`;
}

export const sectionStyles = css`
    .section {
        display: flex;
        flex-direction: column;
    }

    /*
     * An expanded section's header stays at the top of the panel's scroller while its rows scroll under it, and leaves
     * with the section's last row, when the next header takes its place (the owner, 2026-12-02: long lists). One 48 px
     * row, opaque on the panel's own surface (the docked pane and the modal sheet both use surface-container-low), above
     * the rows' switches and sliders. The scrollers keep this height as their scroll padding (layer-panel-styles.ts), so a
     * row the focus or a year's reveal scrolls to lands under the header, never behind it (docs/LESSONS.md 618, 637).
     */
    .section-heading {
        position: var(--hcm-section-heading-position, sticky);
        inset-block-start: 0;
        z-index: 2;
        margin: 0;
        background: var(--md-sys-color-surface-container-low);
    }

    .section-toggle {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;

        /* The state layer and the ring reach 8 px past the text, which starts where the panel's content does. */
        inline-size: calc(100% + 16px);
        min-block-size: 48px;
        padding-inline: 8px 12px;
        margin-inline: -8px;
        border: 0;
        border-radius: var(--md-sys-shape-corner-small);
        background: transparent;
        color: var(--md-sys-color-primary);
        font: inherit;
        font-size: var(--md-sys-typescale-title-small-size);
        font-weight: var(--md-sys-typescale-title-small-weight, 500);
        line-height: var(--md-sys-typescale-title-small-line-height);
        text-align: start;
        cursor: pointer;
    }

    .section-body {
        display: flex;
        flex-direction: column;
        gap: 4px;
    }

    /*
     * The strip's switches are rows of the same segmented list as the overlays below (rowStyles, hcm-overlay-list): each on its own
     * surface, 2 px apart, the group's outer corners large. The list of the featured places opens inside its group.
     */
    .switch-rows {
        display: grid;
        gap: 2px;
        overflow: clip;
        border-radius: var(--md-sys-shape-corner-large);
    }

    .featured-row,
    .labels li {
        padding-inline: 16px;
        background: var(--md-sys-color-surface-container-high);
    }

    /* The heading and the note of the map's labels stand off the groups of rows around them. */
    .labels > :not(ul) {
        padding-block: 8px;
    }

    .featured-row {
        border-radius: var(--md-sys-shape-corner-extra-small);
    }

    .switch-rows .rows > li {
        border-radius: var(--md-sys-shape-corner-extra-small);
    }

    hcm-overlay-list {
        text-align: start;
    }
`;
