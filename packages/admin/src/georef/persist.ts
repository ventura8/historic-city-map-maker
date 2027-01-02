/**
 * Save and Snap for the georeferencer store (`imagery.saveGcps`, M16 snap chunk).
 */
import type { FittedTransform, Gcp, GeorefTransform } from '@hcm/shared';

import type { ContentServices } from '../content/services.js';
import { callImagery, refusalOf, type ImageryRequest } from '../imagery/api.js';
import type { Store } from '../state/store.js';
import { snapOf, type ExtrasLoader } from './extras.js';
import type { OwnFit } from './fit-view.js';
import type { PairHistory } from './history.js';
import { areaCropOf } from './map-area.js';
import { samePairs } from './pairs.js';
import { saveRequestOf } from './save-request.js';
import type { GeorefState } from './state.js';

export interface PersistBase {
    readonly pairs: readonly Gcp[];
    readonly transform: GeorefTransform;
}

export interface PersistHost {
    readonly services: ContentServices;
    readonly cell: Store<GeorefState>;
    readonly history: PairHistory;
    readonly extras: ExtrasLoader;
    base(): PersistBase;
    setBase(value: PersistBase): void;
    /** The store's fit now (the Map area's ring is cut through it). */
    transform(): FittedTransform | null;
    own(): OwnFit | null;
    setOwn(value: OwnFit | null): void;
    refit(pairs: readonly Gcp[], transform: GeorefTransform): void;
}

/** What Save sends: the pairs and, once a map area is drawn, the crop ring it makes through the fit. */
function requestOf(host: PersistHost): ImageryRequest<'imagery.saveGcps'> | null {
    const plain = saveRequestOf(host.services.cityId, host.cell.state);
    const ring = areaCropOf(host.cell.state.area, host.transform());
    return plain === null || ring === null ? plain : { ...plain, crop: ring };
}

/** Saves the current pairs and starts or resumes processing; returns whether the callable accepted them. */
export async function saveGeoref(host: PersistHost): Promise<boolean> {
    const request = requestOf(host);
    if (request === null) {
        return false;
    }
    const sheet = host.cell.state.sheet;
    if (sheet !== null) {
        return saveSheet(host, {
            cityId: request.cityId,
            versionId: request.versionId,
            sheetId: sheet.id,
            transform: request.transform,
            gcps: request.gcps,
        });
    }
    host.cell.update({ saving: true, refusal: null });
    try {
        const answer = await callImagery(host.services.callables, 'imagery.saveGcps', request);
        host.setBase({ pairs: host.cell.state.pairs, transform: request.transform });
        host.setOwn(null);
        host.history.clear();
        host.cell.update({
            saving: false,
            dirty: false,
            canUndo: false,
            saved: answer.versionId,
            area: null,
            areaTool: false,
            marginChoice: undefined,
        });
        host.services.notify({ key: answer.resumed ? 'adminContent.georef.savedResumed' : 'adminContent.georef.savedNew' });
        return true;
    } catch (error) {
        host.cell.update({ saving: false, refusal: refusalOf(error) });
        return false;
    }
}

/** Saves the current pairs on the version without starting a run; the page stays open. */
export async function savePointsGeoref(host: PersistHost): Promise<boolean> {
    const request = requestOf(host);
    if (request === null) {
        return false;
    }
    const sheet = host.cell.state.sheet;
    if (sheet !== null) {
        return saveSheet(host, {
            cityId: request.cityId,
            versionId: request.versionId,
            sheetId: sheet.id,
            transform: request.transform,
            gcps: request.gcps,
        });
    }
    host.cell.update({ saving: true, refusal: null });
    try {
        await callImagery(host.services.callables, 'imagery.saveGcps', { ...request, saveOnly: true });
        host.setBase({ pairs: host.cell.state.pairs, transform: request.transform });
        host.setOwn(null);
        host.history.clear();
        host.cell.update({ saving: false, dirty: false, canUndo: false, area: null, areaTool: false, marginChoice: undefined });
        host.services.notify({ key: 'adminContent.georef.savedPoints' });
        return true;
    } catch (error) {
        host.cell.update({ saving: false, refusal: refusalOf(error) });
        return false;
    }
}

/** M16 Snap my points; reopens the version they make when saved. */
export async function snapGeoref(host: PersistHost): Promise<boolean> {
    host.cell.update({ saving: true, refusal: null });
    const base = host.base();
    const outcome = await snapOf(host.services, host.extras, { ...host.cell.state, base: base.pairs });
    if (outcome.saved !== null) {
        host.refit(base.pairs, base.transform);
    }
    host.cell.update({ saving: false, ...outcome });
    return outcome.saved !== null;
}

/** M20 §24: a sheet's own pairs (`imagery.saveSheetGcps`); nothing renders, the page stays on the sheet. */
async function saveSheet(host: PersistHost, request: ImageryRequest<'imagery.saveSheetGcps'>): Promise<boolean> {
    host.cell.update({ saving: true, refusal: null });
    try {
        await callImagery(host.services.callables, 'imagery.saveSheetGcps', request);
        host.setBase({ pairs: host.cell.state.pairs, transform: request.transform });
        host.setOwn(null);
        host.history.clear();
        host.cell.update({ saving: false, dirty: false, canUndo: false });
        host.services.notify({ key: 'adminContent.georef.sheet.saved' });
        return true;
    } catch (error) {
        host.cell.update({ saving: false, refusal: refusalOf(error) });
        return false;
    }
}

/** A shown refusal goes when the points change, not when a live document (the city, the sheets) arrives after it. */
export function keptRefusal<Refusal>(
    shown: { readonly pairs: readonly Gcp[]; readonly transform: GeorefTransform; readonly refusal: Refusal | null },
    pairs: readonly Gcp[],
    transform: GeorefTransform,
): Refusal | null {
    return transform === shown.transform && samePairs(pairs, shown.pairs) ? shown.refusal : null;
}
