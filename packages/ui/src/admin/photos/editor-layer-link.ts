/**
 * A map picture's live layer (the owner, 2026-12-08): the layer that shows the same scan on the map. Linked, the viewer's
 * timeline opens the layer and no longer lists the picture on its own; "No layer" clears the link.
 */
import type { UiLocale } from '@hcm/shared';
import { html, type TemplateResult } from 'lit';

import { selectField } from './editor-fields.js';
import { photoText } from './photo-text.js';
import type { LayerPickPort, PhotoPatchPort, PhotoValuePort } from './photos-port.js';

export interface LayerLinkInput {
    readonly locale: UiLocale;
    readonly value: PhotoValuePort;
    readonly layers: readonly LayerPickPort[];
    readonly readOnly: boolean;
    readonly edit: (patch: PhotoPatchPort) => void;
}

function layerTitle(locale: UiLocale, { id, label }: LayerPickPort): string {
    if (label === null) {
        return id;
    }
    return `${locale === 'en' ? (label.en ?? label.ro) : label.ro} (${id})`;
}

/** The picker, on a map picture only; a link to a layer that is gone stays listed by its id so it can be cleared. */
export function layerLinkField(input: LayerLinkInput): TemplateResult {
    const { locale, value, layers } = input;
    if (value.kind !== 'map') {
        return html``;
    }
    const current = value.layerId;
    const known = current === undefined || layers.some((layer) => layer.id === current);
    const listed = known ? layers : [...layers, { id: current, label: null }];
    const options = [
        { value: '', label: photoText(locale, 'adminContent.photos.field.layerIdNone') },
        ...listed.map((layer) => ({ value: layer.id, label: layerTitle(locale, layer) })),
    ];
    return html`<fieldset>
        <legend>${photoText(locale, 'adminContent.photos.field.layerId')}</legend>
        ${selectField(
            {
                id: 'photo-layer',
                label: photoText(locale, 'adminContent.photos.field.layerId'),
                hint: photoText(locale, 'adminContent.photos.field.layerIdHint'),
                value: current ?? '',
                error: null,
                options,
                readOnly: input.readOnly,
            },
            (chosen) => {
                input.edit({ layerId: chosen === '' ? undefined : chosen });
            },
        )}
    </fieldset>`;
}
