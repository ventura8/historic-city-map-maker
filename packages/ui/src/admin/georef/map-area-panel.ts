/**
 * The georeferencer's Map area tool (`docs/research/M3-interfaces.md` §10.4, 2026-12-07): the button that opens it and its panel. A
 * drag on the scan draws the rectangle that is the map (`./hcm-scan-viewer.ts`); the four sides can also be typed in scan pixels, which
 * is the keyboard's way. What lies outside is cut off when the version is drawn (Save sends it as the version's crop).
 */
import type { UiLocale } from '@hcm/shared';
import { css, html, nothing, type TemplateResult } from 'lit';

import { contentText } from '../shell/text.js';
import type { GeorefIntentsPort, GeorefViewState, MapAreaPort } from './georef-port.js';

/** What the panel needs of the page's context (`./georef-parts.ts` `GeorefContext`). */
interface AreaContext {
    readonly locale: UiLocale;
    readonly view: GeorefViewState;
    readonly intents: GeorefIntentsPort | null;
    readonly locked: boolean;
}

/** The panel's styles: the four sides typed in scan pixels, beside the buttons. */
export const areaPanelStyles = css`
    /* The Map area's panel: the four sides typed in scan pixels, beside the button that clears them. */
    .area-panel {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px 16px;
    }

    .area-panel > .note {
        flex-basis: 100%;
        margin: 0;
    }

    .area-panel label {
        display: inline-flex;
        align-items: center;
        gap: 8px;
    }

    .area-panel .paper-margin {
        display: grid;
        inline-size: min(100%, 28rem);
        min-inline-size: 0;
        grid-template-columns: minmax(0, 1fr);
    }

    .area-panel select {
        inline-size: 100%;
        min-inline-size: 0;
        min-block-size: 48px;
        font: inherit;
    }

    .area-panel input {
        box-sizing: border-box;
        inline-size: 7rem;
        min-block-size: 48px;
    }
`;

const SIDES = ['left', 'top', 'right', 'bottom'] as const;

type Side = (typeof SIDES)[number];

/** The area as typed: the four fields, each from `shown` when it is empty. */
function typedArea(panel: HTMLElement, shown: MapAreaPort): MapAreaPort {
    const read = (side: Side): number => {
        const value = panel.querySelector<HTMLInputElement>(`input[name="${side}"]`)?.valueAsNumber;
        return value === undefined || Number.isNaN(value) ? shown[side] : value;
    };
    return { left: read('left'), top: read('top'), right: read('right'), bottom: read('bottom') };
}

function sideField(context: AreaContext, side: Side, shown: MapAreaPort, max: number): TemplateResult {
    const label = contentText(context.locale, `adminContent.georef.area.${side}`);
    const typed = (event: Event): void => {
        const panel = (event.currentTarget as HTMLElement).closest<HTMLElement>('.area-panel');
        if (panel !== null) {
            context.intents?.setArea?.(typedArea(panel, shown));
        }
    };
    return html`<label
        >${label} <input name=${side} type="number" min="0" max=${max} step="1" .value=${String(shown[side])} @change=${typed}
    /></label>`;
}

/** The version already has a saved map area and none is drawn now. */
function savedOnly(view: GeorefViewState): boolean {
    return (view.version?.crop ?? null) !== null && (view.area ?? null) === null;
}

/** What the panel says first: a saved area is replaced by a new one, else how to draw one. */
function helpOf(locale: UiLocale, view: GeorefViewState): string {
    return contentText(locale, savedOnly(view) ? 'adminContent.georef.area.saved' : 'adminContent.georef.area.help');
}

/** The last rectangle was too small or outside the scan: what happened, why, and what to do. */
function refusedNote(locale: UiLocale): TemplateResult {
    return html`<p class="alert" role="alert" data-state="area-refused">
        <hcm-icon name="error"></hcm-icon><span>${contentText(locale, 'adminContent.georef.area.refused')}</span>
    </p>`;
}

/** The Map area button, pressed while its panel is open. */
export function areaButton(context: AreaContext): TemplateResult {
    const { locale, view, intents } = context;
    return html`<hcm-button
        variant="outlined"
        icon="crop"
        data-action="map-area"
        .pressed=${view.areaTool === true}
        ?disabled=${context.locked || view.version?.scan === null}
        @click=${() => {
            intents?.setAreaTool?.(view.areaTool !== true);
        }}
        >${contentText(locale, 'adminContent.georef.area.tool')}</hcm-button
    >`;
}

/** The four fields: each side typed, up to the scan's width (left, right) or height (top, bottom). */
function sidesOf(context: AreaContext, shown: MapAreaPort, scan: { readonly width: number; readonly height: number }): TemplateResult[] {
    const limit = { left: scan.width, right: scan.width, top: scan.height, bottom: scan.height };
    return SIDES.map((side) => sideField(context, side, shown, limit[side]));
}

/** The scan the panel is for: the tool is open and the version has one; else null. */
function openOn(view: GeorefViewState): NonNullable<GeorefViewState['version']>['scan'] {
    return view.areaTool === true ? (view.version?.scan ?? null) : null;
}

function marginField({ locale, view, intents, locked }: AreaContext): TemplateResult {
    const chosen = view.marginChoice ?? view.version?.marginMode ?? 'edge';
    const modes = ['edge', 'hull', 'off'] as const;
    const change = (event: Event): void => {
        const mode = modes[(event.currentTarget as HTMLSelectElement).selectedIndex];
        if (mode !== undefined) {
            intents?.setMarginMode?.(mode);
        }
    };
    return html`<label class="paper-margin">
        ${contentText(locale, 'adminContent.georef.area.paper')}
        <select name="paper-margin" @change=${change} ?disabled=${locked}>
            ${modes.map(
                (mode) =>
                    html`<option value=${mode} .selected=${chosen === mode}>
                        ${contentText(locale, `adminContent.georef.area.paper.${mode}`)}
                    </option>`,
            )}
        </select>
    </label>`;
}

/** The paper margin choice, for a whole scan only (a sheet of a series is cut by its own area). */
function marginOf(context: AreaContext): TemplateResult | typeof nothing {
    return (context.view.sheet ?? null) === null ? marginField(context) : nothing;
}

/** The panel: how to draw the area, its four sides, Whole scan and Clear; nothing while the tool is closed. */
export function areaPanel(context: AreaContext): TemplateResult {
    const { locale, view, intents } = context;
    const scan = openOn(view);
    if (scan === null) {
        return html``;
    }
    const whole = { left: 0, top: 0, right: scan.width, bottom: scan.height };
    const shown = view.area ?? whole;
    return html`<div
        class="area-panel"
        role="group"
        aria-label=${contentText(locale, 'adminContent.georef.area.tool')}
        data-state="map-area"
    >
        ${marginOf(context)}
        <p class="note">${helpOf(locale, view)}</p>
        ${view.areaRefused === true ? refusedNote(locale) : nothing} ${sidesOf(context, shown, scan)}
        <hcm-button
            variant="text"
            data-action="area-whole"
            @click=${() => {
                intents?.setArea?.(whole);
            }}
            >${contentText(locale, 'adminContent.georef.area.whole')}</hcm-button
        >
        <hcm-button
            variant="text"
            data-action="area-clear"
            @click=${() => {
                intents?.setArea?.(null);
            }}
            >${contentText(locale, 'adminContent.georef.area.clear')}</hcm-button
        >
    </div>`;
}
