/**
 * Put back this version (lesson 759, follow-up of 2026-12-08): beside a superseded version the version page reads the version its layer
 * shows now (the layer's `currentVersion`), so the question before `imagery.makeLive` names both and their checkpoint errors.
 */
import { FIRESTORE_PATHS, layerDocSchema, layerVersionReadSchema, type LayerDoc, type LayerVersionDoc } from '@hcm/shared';

import { LiveDoc } from '../content/doc.js';
import type { ContentServices } from '../content/services.js';
import { versionViewOf, type VersionView } from './version-view.js';

export class LiveVersion {
    readonly #cityId: string;
    readonly #layer: LiveDoc<LayerDoc>;
    readonly #version: LiveDoc<LayerVersionDoc>;
    #layerId: string | null = null;
    #versionId: string | null = null;

    constructor(services: ContentServices, changed: () => void) {
        const { store, clock } = services;
        const denied = (): void => {
            services.denied();
        };
        this.#cityId = services.cityId;
        this.#layer = new LiveDoc({ store, clock, denied, schema: layerDocSchema, changed });
        this.#version = new LiveDoc({ store, clock, denied, schema: layerVersionReadSchema, changed });
    }

    /** Follows the layer of `version` while it is superseded; any other version follows nothing. */
    follow(version: VersionView | undefined): void {
        const layerId = version?.state === 'superseded' ? version.layerId : null;
        if (layerId !== this.#layerId) {
            this.#showLayer(layerId);
        }
        this.#followVersion(this.#currentId());
    }

    /** The version the layer shows now, once read (null: none, or not read yet). */
    view(): VersionView | null {
        const doc = this.#versionId === null ? null : this.#version.state.doc;
        return doc === null ? null : versionViewOf(doc);
    }

    stop(): void {
        this.#layer.stop();
        this.#version.stop();
        this.#layerId = null;
        this.#versionId = null;
    }

    #showLayer(layerId: string | null): void {
        this.stop();
        this.#layerId = layerId;
        if (layerId !== null) {
            this.#layer.show(FIRESTORE_PATHS.layer(this.#cityId, layerId));
        }
    }

    /** The layer's `currentVersion`, while a layer is followed and read. */
    #currentId(): string | null {
        return this.#layerId === null ? null : (this.#layer.state.doc?.data.currentVersion ?? null);
    }

    #followVersion(id: string | null): void {
        if (id === this.#versionId) {
            return;
        }
        this.#versionId = id;
        if (id === null) {
            this.#version.stop();
        } else {
            this.#version.show(FIRESTORE_PATHS.layerVersion(this.#cityId, id));
        }
    }
}
