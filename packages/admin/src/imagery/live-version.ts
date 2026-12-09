/**
 * Put back this version (lesson 759, follow-up of 2026-12-08, lesson 889): beside a superseded version the version page reads the
 * version its layer shows now (the layer's `currentVersion`), so the question before `imagery.makeLive` names both and their
 * checkpoint errors.
 */
import { FIRESTORE_PATHS, layerDocSchema, layerVersionReadSchema, type LayerDoc, type LayerVersionDoc } from '@hcm/shared';

import { LiveDoc } from '../content/doc.js';
import type { ContentServices } from '../content/services.js';
import { versionViewOf, type VersionView } from './version-view.js';

/** A superseded version follows the layer's live version; one awaiting approval follows its layer's licence. */
export function followsLayer(version: VersionView | undefined): version is VersionView {
    return version?.state === 'superseded' || version?.state === 'awaiting_approval';
}

export class LiveVersion {
    readonly #cityId: string;
    readonly #layer: LiveDoc<LayerDoc>;
    readonly #version: LiveDoc<LayerVersionDoc>;

    constructor(services: ContentServices, changed: () => void) {
        const { store, clock } = services;
        const denied = (): void => {
            services.denied();
        };
        this.#cityId = services.cityId;
        this.#layer = new LiveDoc({ store, clock, denied, schema: layerDocSchema, changed });
        this.#version = new LiveDoc({ store, clock, denied, schema: layerVersionReadSchema, changed });
    }

    /** Follows the layer of `version` while it is superseded, and the version that layer shows; any other version follows nothing. */
    follow(version: VersionView | undefined): void {
        const layer = followsLayer(version) ? FIRESTORE_PATHS.layer(this.#cityId, version.layerId) : '';
        this.#watch(this.#layer, layer);
        this.#watch(this.#version, this.#currentPath(version?.state === 'superseded' ? layer : ''));
    }

    /** The followed layer's licence, once read. */
    licence() {
        return this.#layer.path === '' ? undefined : this.#layer.state.doc?.data.rights?.licence;
    }

    view(): VersionView | null {
        const doc = this.#version.path === '' ? null : this.#version.state.doc;
        return doc === null ? null : versionViewOf(doc);
    }

    stop(): void {
        this.#layer.stop();
        this.#version.stop();
    }

    /** The path of the version the followed layer shows ('' when no layer is followed or it shows none). */
    #currentPath(layer: string): string {
        const id = layer === '' ? undefined : this.#layer.state.doc?.data.currentVersion;
        return id === undefined ? '' : FIRESTORE_PATHS.layerVersion(this.#cityId, id);
    }

    /** `live` watches `path` ('' stops it); the same path goes on unchanged. */
    #watch<T>(live: LiveDoc<T>, path: string): void {
        if (path === live.path) {
            return;
        }
        if (path === '') {
            live.stop();
        } else {
            live.show(path);
        }
    }
}
