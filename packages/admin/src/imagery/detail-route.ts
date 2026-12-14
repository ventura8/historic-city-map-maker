import { isId } from '@hcm/shared';

import type { ImageryDetail } from './state.js';

/** The routed item's id when it is a `kind`, else null. */
export function routedId(detail: ImageryDetail | null, kind: ImageryDetail['kind']): string | null {
    return detail?.kind === kind ? detail.id : null;
}

/** The routed item of `#/imagery/<kind>/<id>`, or null for the area alone (or an address that names none). */
export function detailOf(params: readonly string[]): ImageryDetail | null {
    const [kind, id] = params;
    return isDetailKind(kind) && isId(id) ? { kind, id } : null;
}

/** The layer of `#/imagery/replace/<layerId>` (the layer editor's Replace image), or null. */
export function replaceOf(params: readonly string[]): string | null {
    const [kind, id] = params;
    return kind === 'replace' && isId(id) ? id : null;
}

function isDetailKind(kind: string | undefined): kind is ImageryDetail['kind'] {
    return kind === 'scene' || kind === 'version' || kind === 'archive';
}

/** The same routed item (or none on both sides). */
export function sameDetail(a: ImageryDetail | null, b: ImageryDetail | null): boolean {
    return a === b || (a !== null && b !== null && a.kind === b.kind && a.id === b.id);
}

/** `#/imagery/add-sheets/<layer>/<version>`: the version an archive series' missing sheets are added to. */
export function addSheetsOf(params: readonly string[]): { readonly layerId: string; readonly versionId: string } | null {
    const [route, layerId, versionId] = params;
    return route === 'add-sheets' && isId(layerId) && isId(versionId) ? { layerId, versionId } : null;
}
