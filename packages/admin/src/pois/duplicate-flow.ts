/**
 * Save with the duplicate check: a place named like another within 50 m opens the duplicate dialog
 * (`duplicates.ts`) instead of saving; Save anyway saves it, Merge into it merges it (`merge.ts`).
 */
import type { WriteOutcome } from '../content/services.js';
import type { Store } from '../state/store.js';
import type { PlaceActions } from './actions.js';
import { findDuplicatePlace } from './duplicates.js';
import type { PlaceEditor } from './editor.js';
import type { PoisIntents, PoisState } from './state.js';

export class DuplicateFlow {
    readonly #cell: Store<PoisState>;
    readonly #actions: PlaceActions;
    readonly #editor: () => PlaceEditor | null;

    constructor(cell: Store<PoisState>, actions: PlaceActions, editor: () => PlaceEditor | null) {
        this.#cell = cell;
        this.#actions = actions;
        this.#editor = editor;
    }

    /** Saves the open place, unless another place nearby has its name: then the dialog opens and nothing is saved. */
    async save(): Promise<WriteOutcome | null> {
        const editor = this.#editor();
        if (editor === null) {
            return null;
        }
        const draft = editor.state.draft;
        const duplicate = draft === null ? null : findDuplicatePlace(editor.id, draft.value, this.#cell.state.list.items);
        if (duplicate !== null) {
            this.#cell.update({ duplicate });
            return null;
        }
        return this.#actions.save(editor);
    }

    async saveAnyway(): Promise<WriteOutcome | null> {
        this.dismiss();
        const editor = this.#editor();
        return editor === null ? null : this.#actions.save(editor);
    }

    async merge(): Promise<WriteOutcome | null> {
        const editor = this.#editor();
        const target = this.#target();
        if (editor === null || target === null) {
            // The other place was deleted while the dialog was open: say so instead of closing silently.
            this.#goneTarget(target === null);
            return null;
        }
        return this.#actions.merge(editor, target, () => {
            const { list } = this.#cell.state;
            this.#cell.update({ duplicate: null, list: { ...list, items: list.items.filter((item) => item.id !== editor.id) } });
        });
    }

    /** The place the dialog offers to merge into, while it is still in the list. */
    #target(): PoisState['list']['items'][number] | null {
        const duplicate = this.#cell.state.duplicate;
        return duplicate === null ? null : (this.#cell.state.list.items.find((item) => item.id === duplicate.id) ?? null);
    }

    #goneTarget(gone: boolean): void {
        this.dismiss();
        if (gone) {
            this.#actions.refused('gone');
        }
    }

    /** The editor's Save and the duplicate dialog's answers. */
    intents(): Pick<PoisIntents, 'save' | 'saveAnyway' | 'mergeDuplicate' | 'dismissDuplicate'> {
        return {
            save: () => this.save(),
            saveAnyway: () => this.saveAnyway(),
            mergeDuplicate: () => this.merge(),
            dismissDuplicate: () => {
                this.dismiss();
            },
        };
    }

    dismiss(): void {
        this.#cell.update({ duplicate: null });
    }
}
