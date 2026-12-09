/**
 * The missing sheets of an archive version imported before `source.missingSheets` existed (docs/research/M20-import-local.md): read
 * once per layout revision from the version's stitched layout file and its sheet names (`../tiles/legacy-inventory.ts`), both loaded
 * on demand so the version page's chunk does not carry them.
 */
import type { LayerVersionDoc } from '@hcm/shared';

import type { Stored } from '../content/services.js';
import type { FilePort } from './files.js';

/** An archive version that does not name its own missing sheets. */
function unrecorded(doc: Stored<LayerVersionDoc>): boolean {
    const source = doc.data.source;
    return source?.kind === 'archive' && source.missingSheets === undefined;
}

function revisionOf(version: LayerVersionDoc): number | undefined {
    return version.help?.stitched?.layout?.revision;
}

/** The key of the layout to read the missing sheets from: an unrecorded archive version, stitched; else null. */
function layoutRevisionOf(doc: Stored<LayerVersionDoc>): string | null {
    const revision = unrecorded(doc) ? revisionOf(doc.data) : undefined;
    return revision === undefined ? null : `${doc.id}/${String(revision)}`;
}

export class LegacySheets {
    readonly #files: FilePort;
    readonly #cityId: string;
    readonly #arrived: () => void;
    #key = '';
    #sheets: readonly string[] = [];

    constructor(files: FilePort, cityId: string, arrived: () => void) {
        this.#files = files;
        this.#cityId = cityId;
        this.#arrived = arrived;
    }

    /** The version's missing sheets from its layout, once read (empty until then); undefined when the version names its own. */
    of(doc: Stored<LayerVersionDoc>): readonly string[] | undefined {
        const key = layoutRevisionOf(doc);
        if (key === null) {
            return undefined;
        }
        if (this.#key !== key) {
            this.#key = key;
            this.#sheets = [];
            void this.#read(key, doc).catch(() => undefined);
        }
        return this.#sheets;
    }

    /** The version's view with the missing sheets read from its layout, when it does not name them itself. */
    view<View extends object>(doc: Stored<LayerVersionDoc>, view: View): View {
        const sheets = this.of(doc);
        return sheets === undefined ? view : { ...view, missingSheets: sheets };
    }

    async #read(key: string, doc: Stored<LayerVersionDoc>): Promise<void> {
        const [{ layoutOf }, { legacyInventory }] = await Promise.all([import('../tiles/load.js'), import('../tiles/legacy-inventory.js')]);
        const layout = await layoutOf(this.#files, { cityId: this.#cityId, layerId: doc.data.layerId, versionId: doc.id });
        if (this.#key === key && layout !== null) {
            this.#sheets = legacyInventory(layout.sheets);
            this.#arrived();
        }
    }
}
