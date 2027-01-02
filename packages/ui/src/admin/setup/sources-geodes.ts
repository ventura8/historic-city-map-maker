/**
 * The SPOT row's key box on the Sources card (M32, `docs/research/M32-spot.md` §3): the link to CNES's site, where the owner creates the
 * free account, and the box the key is pasted into (`type=password`): a paste saves at once, Enter does the same for a typed key. What is
 * not a whole key is said at the box and never sent. The key itself is never shown again, only when it was saved.
 */
import { html, type TemplateResult } from 'lit';

import type { SetupMessage, SetupViewState } from './setup-port.js';
import { actionLink, type SourcesText } from './sources-parts.js';

/** The page CNES's account and key are made on. */
const GEODES_PORTAL = 'https://geodes-portal.cnes.fr/';
/** What `setup.saveGeodes` takes: printable, no spaces. */
const WHOLE_KEY = /^[\x21-\x7e]{8,512}$/;

export interface GeodesContext {
    readonly t: SourcesText;
    readonly day: (iso: string) => string;
    readonly message: (message: SetupMessage) => string;
    readonly view: SetupViewState['sources']['geodes'];
    /** The text in the box was not a whole key. */
    readonly partial: boolean;
    save(apiKey: string): void;
    notWhole(): void;
}

function submit(context: GeodesContext, box: HTMLInputElement): void {
    const apiKey = box.value.trim();
    if (!WHOLE_KEY.test(apiKey)) {
        context.notWhole();
        return;
    }
    box.value = '';
    context.save(apiKey);
}

/** The line under the box: being saved, saved on a day, or what to do. */
function hintOf({ t, view, day }: GeodesContext): string {
    if (view.busy) {
        return t('adminSources.spot.key.saving');
    }
    return view.savedAt === null ? t('adminSources.spot.key.hint') : t('adminSources.spot.key.saved', { date: day(view.savedAt) });
}

function problemOf({ t, view, message, partial }: GeodesContext): string {
    if (partial) {
        return t('adminSources.spot.key.short');
    }
    return view.error === null ? '' : `${message(view.error)} ${t('adminSources.spot.key.prepare')}`;
}

export function geodesKey(context: GeodesContext): TemplateResult {
    const { t, view } = context;
    return html`${actionLink(t('adminSources.account.geodes.signUp'), GEODES_PORTAL, true)}
        <div class="field">
            <label for="geodes-key">${t('adminSources.spot.key.label')}</label>
            <input
                id="geodes-key"
                type="password"
                autocomplete="off"
                spellcheck="false"
                aria-describedby="geodes-hint geodes-problem"
                ?disabled=${view.busy}
                @input=${(event: InputEvent) => {
                    if (event.inputType === 'insertFromPaste') {
                        submit(context, event.target as HTMLInputElement);
                    }
                }}
                @keydown=${(event: KeyboardEvent) => {
                    if (event.key === 'Enter') {
                        submit(context, event.target as HTMLInputElement);
                    }
                }}
            />
            <p id="geodes-hint" class="hint" role="status">${hintOf(context)}</p>
            <p id="geodes-problem" class="alert" role="alert">${problemOf(context)}</p>
        </div>`;
}
