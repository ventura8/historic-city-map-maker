/**
 * The layer editor's Join again flow: opens an editable list of the joined layer's frames (pre-filled from
 * `provenance.usgsParts`) and calls `imagery.join` with `targetLayerId` to queue a new version of the same layer,
 * keeping the published version until the new one is approved.
 */
import type { ApiErrorCode, LayerDoc } from '@hcm/shared';

import type { ContentServices } from '../content/services.js';
import { CallableFailure } from '../firebase/ports.js';
import { codeOf } from './deletion.js';

export interface RejoinRefusal {
    readonly code: ApiErrorCode;
    readonly params?: Readonly<Record<string, string>>;
}

export interface RejoinState {
    readonly layerId: string;
    readonly framesText: string;
    readonly sending: boolean;
    readonly refusal: RejoinRefusal | null;
}

export interface RejoinTarget {
    readonly id: string;
    readonly parts: readonly string[];
}

/** The open joined layer's id and frames, or null. */
export function rejoinTargetOf(
    editor: { readonly id: string; readonly draft: { readonly base: { readonly data: LayerDoc } | null } } | null,
): RejoinTarget | null {
    if (editor === null) {
        return null;
    }
    const parts = editor.draft.base?.data.provenance?.usgsParts;
    return parts === undefined ? null : { id: editor.id, parts };
}

export interface RejoinIntents {
    openRejoin(): void;
    editRejoin(framesText: string): void;
    submitRejoin(): Promise<string | null>;
    closeRejoin(): void;
}

/** Splits user-entered frame ids (lines, commas or spaces), trimmed and deduplicated. */
export function parseFrameIds(text: string): string[] {
    const unique = new Set<string>();
    for (const part of text.split(/[\s,]+/u)) {
        const trimmed = part.trim();
        if (trimmed !== '') {
            unique.add(trimmed);
        }
    }
    return [...unique];
}

function refusalOf(error: unknown): RejoinRefusal {
    const code = codeOf(error);
    if (error instanceof CallableFailure && error.details.params !== undefined) {
        return { code, params: error.details.params };
    }
    return { code };
}

export class LayerRejoin {
    readonly #services: ContentServices;
    readonly #changed: (state: RejoinState | null) => void;
    #state: RejoinState | null = null;

    constructor(services: ContentServices, changed: (state: RejoinState | null) => void) {
        this.#services = services;
        this.#changed = changed;
    }

    intents(target: () => RejoinTarget | null): RejoinIntents {
        return {
            openRejoin: () => {
                const current = target();
                if (current !== null) {
                    this.open(current.id, current.parts);
                }
            },
            editRejoin: this.edit.bind(this),
            submitRejoin: () => this.submit(),
            closeRejoin: this.close.bind(this),
        };
    }

    open(layerId: string, parts: readonly string[]): void {
        if (this.#services.readOnly()) {
            return;
        }
        this.#set({ layerId, framesText: parts.join('\n'), sending: false, refusal: null });
    }

    edit(framesText: string): void {
        if (this.#state === null || this.#state.sending) {
            return;
        }
        this.#set({ ...this.#state, framesText, refusal: null });
    }

    close(): void {
        if (this.#state !== null) {
            this.#set(null);
        }
    }

    async submit(): Promise<string | null> {
        const current = this.#state;
        if (current === null || current.sending || this.#services.readOnly()) {
            return null;
        }
        const entityIds = parseFrameIds(current.framesText);
        if (entityIds.length < 2) {
            return null;
        }
        return this.#queue(current, entityIds);
    }

    async #queue(current: RejoinState, entityIds: string[]): Promise<string | null> {
        this.#set({ ...current, sending: true, refusal: null });
        try {
            const { versionId } = await this.#services.callables.call('imagery.join', {
                cityId: this.#services.cityId,
                entityIds,
                targetLayerId: current.layerId,
            });
            return this.#succeeded(current.layerId, versionId);
        } catch (error) {
            this.#failed(current, error);
            return null;
        }
    }

    #succeeded(layerId: string, versionId: string): string | null {
        if (this.#state?.layerId !== layerId) {
            return null;
        }
        this.#set(null);
        this.#services.notify({ key: 'adminContent.imagery.layer.rejoinStarted' });
        return versionId;
    }

    #failed(current: RejoinState, error: unknown): void {
        if (this.#state?.layerId === current.layerId) {
            this.#set({ ...current, sending: false, refusal: refusalOf(error) });
        }
    }

    #set(next: RejoinState | null): void {
        this.#state = next;
        this.#changed(next);
    }
}
