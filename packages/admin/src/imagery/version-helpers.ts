/**
 * Small pure helpers of the version page (`version.ts`): a document state mapped to a view, the Studio file and the
 * version a recalibration was based on.
 */
import { tilesetName } from '@hcm/shared';

import type { DocState } from '../content/doc.js';
import type { Stored } from '../content/services.js';
import type { VersionView } from './version-view.js';

/** A live document's state with its data mapped (loading and errors kept). */
export function mapped<From, To>(state: DocState<From>, map: (doc: Stored<From>) => To): DocState<To> {
    return { ...state, doc: state.doc === null ? null : { ...state.doc, data: map(state.doc) } };
}

export interface StudioFile {
    readonly path: string;
    readonly name: string;
}

/** The Studio file of `version`, saved as `<tileset name>.tif` so the tileset Studio makes is named after it. */
export function studioFileOf(cityId: string, version: VersionView): StudioFile | null {
    const path = version.output?.studioPath ?? null;
    return path === null ? null : { path, name: `${tilesetName(cityId, version.layerId)}.tif` };
}

/** M16: the version a recalibration was based on (none for any other version). */
export function currentIdOf(version: VersionView | undefined): string | null {
    return version === undefined || version.recalibration === null ? null : version.basedOn;
}
