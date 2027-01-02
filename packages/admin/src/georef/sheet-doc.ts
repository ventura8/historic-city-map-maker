/**
 * M20 §24 (`docs/research/M20-import-local.md`): the georeferencer on one sheet of a series (`#/georef/<version>/<sheet>`). The version's
 * live document is shown with the sheet's own pairs in place of the version's, so the store edits, fits and undoes them as it does a
 * whole map; Save sends them to `imagery.saveSheetGcps` (`persist.ts`), the scan pane opens on the sheet's box, and the page shows the
 * sheet's place in the series, its error, Previous and Next, and Exclude sheet. Without a sheet it is the version's document as before.
 */
import {
    SHEET_ID_PATTERN,
    layerVersionDocSchema,
    neighbourSheets,
    sheetErrorM,
    versionSheetDocSchema,
    type LayerVersionDoc,
    type VersionSheetDoc,
} from '@hcm/shared';

import { LiveDoc, LOADING_DOC, type DocState } from '../content/doc.js';
import { LiveList, WHOLE_LIMIT, type ListState } from '../content/list.js';
import type { ContentServices } from '../content/services.js';
import { callImagery, refusalOf } from '../imagery/api.js';
import type { Store } from '../state/store.js';
import type { GeorefState, GeorefVersion, SheetView } from './state.js';

export interface SheetDocDeps {
    readonly services: ContentServices;
    readonly cell: Store<GeorefState>;
    readonly changed: (state: DocState<LayerVersionDoc>) => void;
}

interface SheetItem {
    readonly id: string;
    readonly index: number;
}

/** The version with the sheet's own pairs (none: no pairs yet) in place of the whole map's. */
export function withSheet(version: LayerVersionDoc, sheet: VersionSheetDoc): LayerVersionDoc {
    if (sheet.georef !== undefined) {
        return { ...version, georef: sheet.georef };
    }
    return Object.fromEntries(Object.entries(version).filter(([key]) => key !== 'georef')) as LayerVersionDoc;
}

/** What the page shows of the sheet among the series' sheets (in index order). */
export function sheetViewOf(id: string, sheet: VersionSheetDoc, items: readonly SheetItem[]): SheetView {
    const ids = [...items].sort((a, b) => a.index - b.index).map((item) => item.id);
    const { previous = null, next = null } = neighbourSheets(ids, id);
    const errorM = sheetErrorM(sheet) ?? null;
    const position = ids.indexOf(id) + 1;
    return {
        id,
        index: sheet.index,
        name: sheet.name,
        excluded: sheet.excluded === true,
        errorM,
        position,
        total: ids.length,
        previous,
        next,
    };
}

export class SheetDoc {
    readonly #deps: SheetDocDeps;
    readonly #version: LiveDoc<LayerVersionDoc>;
    readonly #sheet: LiveDoc<VersionSheetDoc>;
    readonly #list: LiveList<VersionSheetDoc, SheetItem>;
    #sheetId: string | null = null;
    #state: DocState<LayerVersionDoc> = LOADING_DOC;

    constructor(deps: SheetDocDeps) {
        this.#deps = deps;
        const { store, clock, denied } = deps.services;
        const merge = (): void => {
            this.#merge();
        };
        this.#version = new LiveDoc({ store, clock, denied, schema: layerVersionDocSchema, changed: merge });
        this.#sheet = new LiveDoc({ store, clock, denied, schema: versionSheetDocSchema, changed: merge });
        const map = (doc: { readonly id: string; readonly data: VersionSheetDoc }): SheetItem => ({ id: doc.id, index: doc.data.index });
        this.#list = new LiveList({
            store,
            clock,
            denied,
            collection: '',
            schema: versionSheetDocSchema,
            map,
            changed: merge,
            whole: true,
        });
    }

    get state(): DocState<LayerVersionDoc> {
        return this.#state;
    }

    /** The sheet's box, where the scan pane opens; null: the whole map. */
    get box(): GeorefVersion['opening'] {
        return this.#sheetId === null ? null : (this.#sheet.state.doc?.data.box ?? null);
    }

    /** True when `sheetId` (a route's second part) is the one shown. */
    same(sheetId: string | undefined): boolean {
        return (sheetId ?? null) === this.#sheetId;
    }

    show(path: string, sheetId: string | undefined): void {
        this.#sheetId = sheetId !== undefined && SHEET_ID_PATTERN.test(sheetId) ? sheetId : null;
        this.#state = LOADING_DOC;
        if (this.#sheetId !== null) {
            this.#sheet.show(`${path}/sheets/${this.#sheetId}`);
            this.#list.showIn(`${path}/sheets`, { limit: WHOLE_LIMIT });
        }
        this.#version.show(path);
    }

    retry(): void {
        this.#version.retry();
        if (this.#sheetId !== null) {
            this.#sheet.retry();
        }
    }

    stop(): void {
        this.#version.stop();
        this.#sheet.stop();
        this.#list.stop();
        this.#sheetId = null;
        this.#deps.cell.update({ sheet: null, sheetMissing: false });
    }

    /** List the sheets: `imagery.applySheets` (a parked series lists them; one on the map is drawn again, which lists them). */
    async list(): Promise<boolean> {
        const { services } = this.#deps;
        const versionId = this.#deps.cell.state.versionId;
        if (versionId === null) {
            return false;
        }
        this.#deps.cell.update({ refusal: null });
        try {
            const result = await callImagery(services.callables, 'imagery.applySheets', {
                cityId: services.cityId,
                versionId,
                listOnly: true,
            });
            if (result.versionId !== versionId) {
                globalThis.location.hash = `#/georef/${encodeURIComponent(result.versionId)}/s0000`;
            }
            services.notify({ key: 'adminContent.georef.sheet.listing' });
            return true;
        } catch (error) {
            this.#deps.cell.update({ refusal: refusalOf(error) });
            return false;
        }
    }

    /** Exclude sheet (or bring it back): `imagery.excludeSheet`; the live sheet shows the answer. */
    async exclude(excluded: boolean): Promise<boolean> {
        const { services } = this.#deps;
        const versionId = this.#deps.cell.state.versionId;
        if (this.#sheetId === null || versionId === null) {
            return false;
        }
        this.#deps.cell.update({ refusal: null });
        try {
            await callImagery(services.callables, 'imagery.excludeSheet', {
                cityId: services.cityId,
                versionId,
                sheetId: this.#sheetId,
                excluded,
            });
            return true;
        } catch (error) {
            this.#deps.cell.update({ refusal: refusalOf(error) });
            return false;
        }
    }

    #merge(): void {
        const version = this.#version.state;
        this.#state = this.#sheetId === null ? version : this.#merged(version, this.#sheet.state, this.#list.list);
        this.#deps.changed(this.#state);
    }

    #merged(version: DocState<LayerVersionDoc>, sheet: DocState<VersionSheetDoc>, list: ListState<SheetItem>): DocState<LayerVersionDoc> {
        const versionDoc = version.doc;
        const sheetDoc = sheet.doc;
        if (versionDoc === null || sheetDoc === null) {
            return this.#unmerged(version, sheet);
        }
        this.#deps.cell.update({ sheet: sheetViewOf(this.#sheetId ?? '', sheetDoc.data, list.items), sheetMissing: false });
        return { ...version, doc: { ...versionDoc, data: withSheet(versionDoc.data, sheetDoc.data) } };
    }

    /** No version or no sheet yet: the version as it is once the sheet is known missing, else still loading. */
    #unmerged(version: DocState<LayerVersionDoc>, sheet: DocState<VersionSheetDoc>): DocState<LayerVersionDoc> {
        const missing = sheet.status === 'ready';
        this.#deps.cell.update({ sheet: null, sheetMissing: missing && version.doc !== null });
        return missing ? version : { ...version, status: 'loading' };
    }
}
