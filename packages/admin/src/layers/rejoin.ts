/**
 * Join again reads the current join's source parts. USGS frame ids can be edited. Archive joins keep their recorded sheets.
 * Both requests target the open layer so its published mosaic remains visible until approval.
 */
import { FIRESTORE_PATHS, layerVersionReadSchema, type ApiErrorCode, type LayerDoc, type LayerVersionDoc } from '@hcm/shared';

import { readOnce, type ReadAnswer, type ReadFailure } from '../content/read-once.js';
import type { ContentServices } from '../content/services.js';
import { CallableFailure } from '../firebase/ports.js';
import { codeOf } from './deletion.js';

interface RejoinRefusal {
    readonly code: ApiErrorCode;
    readonly params?: Readonly<Record<string, string>>;
}

export interface RejoinState {
    readonly layerId: string;
    readonly archive?: boolean;
    readonly framesText: string;
    readonly sending: boolean;
    readonly refusal: RejoinRefusal | null;
}

export interface RejoinTarget {
    readonly id: string;
    readonly parts: readonly string[];
    readonly currentVersion?: string | undefined;
}

/** The open joined layer's id and frames, or null. */
export function rejoinTargetOf(
    editor: { readonly id: string; readonly draft: { readonly base: { readonly data: LayerDoc } | null } } | null,
    if (!editor?.draft.base) {
    if (editor === null || editor.draft.base === null) {
        return null;
    }
    const layer = editor.draft.base.data;
    const parts = layer.provenance?.usgsParts;
    return parts === undefined ? null : { id: editor.id, parts, currentVersion: layer.currentVersion };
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

function readError(failure: ReadFailure | null): ApiErrorCode {
    if (failure === 'denied') {
        return 'apiError.notAdmin';
    }
    return failure === null ? 'apiError.notFound' : 'apiError.unavailable';
}

function loadedVersionState(state: RejoinState, version: LayerVersionDoc): RejoinState {
    const { source } = version;
    if (source?.kind !== 'join') {
        return { ...state, sending: false };
    }
    const archive = source.parts.every((part) => part.entityId === part.versionId);
    const framesText = source.parts.map((part) => part.entityId).join('\n');
    return { ...state, archive, framesText, sending: false };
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
                    void this.open(current.id, current.parts, current.currentVersion);
                }
            },
            editRejoin: this.edit.bind(this),
            submitRejoin: () => this.submit(),
            closeRejoin: this.close.bind(this),
        };
    }

    async open(layerId: string, parts: readonly string[], versionId?: string): Promise<void> {
        if (this.#services.readOnly()) {
            return;
        }
        const state = { layerId, framesText: parts.join('\n'), sending: versionId !== undefined, refusal: null };
        this.#set(state);
        if (versionId !== undefined) {
            await this.#loadVersion(state, versionId);
        }
    }

    async #loadVersion(state: RejoinState, versionId: string): Promise<void> {
        try {
            const read = await readOnce(this.#services, FIRESTORE_PATHS.layerVersions(this.#services.cityId), layerVersionReadSchema, {
                where: [['__name__', '==', versionId]],
                limit: 1,
            });
            if (this.#state === state) {
                this.#loaded(state, read);
            }
        } catch (error) {
            if (this.#state === state) {
                this.#failed({ ...state, framesText: '', archive: true }, error);
            }
        }
    }

    #loaded(state: RejoinState, read: ReadAnswer<LayerVersionDoc>): void {
        const version = read.page?.docs[0]?.data;
        if (version === undefined) {
            const code = readError(read.failure);
            this.#set({ ...state, framesText: '', archive: true, sending: false, refusal: { code } });
            return;
        }
        this.#set(loadedVersionState(state, version));
    }

    edit(framesText: string): void {
        if (this.#state === null || this.#state.sending || this.#state.archive === true) {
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
                ...(current.archive === true ? { versionIds: entityIds } : { entityIds }),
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
