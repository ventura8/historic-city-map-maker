/**
 * `<hcm-local-replace>` (`docs/research/M20-import-local.md` §23; behaviour A236), in Import local files under the archives: Replace
 * layers from files on a computer. The owner pastes one line per layer (`layerId<TAB>path[<TAB>computer]`) and Queue sends them
 * (`imagery.queueLocalReplace`); below, each queued replacement live: waiting for its computer, being read, read, its new version
 * waiting for approval (a link to it), or failed with what happened and what to do. The computer reads only its Downloads folder.
 */
import { DEFAULT_LOCALE, type LocalImportReason, type UiLocale } from '@hcm/shared';
import { translateAdminArchiveReplace, type AdminArchiveReplaceKey } from '@hcm/shared/admin-archive-replace';
import { html, LitElement, type PropertyValues, type TemplateResult } from 'lit';

import { errorTemplate, loadingTemplate } from '../editing/states.js';
import { EMPTY } from '../shell/empty.js';
import { contentText, noticeOf } from '../shell/text.js';
import { archiveStyles, count } from './archive-element.js';
import type { ArchiveHostPort, ReplaceFeedPort, ReplaceOutcomePort, ReplaceRowPort, ReplaceViewPort } from './archive-port.js';

export const HCM_LOCAL_REPLACE_TAG = 'hcm-local-replace';

/** What to say of each failure: what happened, and what to do. */
const WHY: Readonly<Record<LocalImportReason, AdminArchiveReplaceKey>> = {
    'path-parent': 'adminArchive.replace.why.pathParent',
    'path-relative': 'adminArchive.replace.why.pathRelative',
    'outside-folders': 'adminArchive.replace.why.outsideFolders',
    'not-a-file': 'adminArchive.replace.why.notAFile',
    missing: 'adminArchive.replace.why.missing',
    'sheet-conflict': 'adminArchive.replace.why.sheetConflict',
    'originals-missing': 'adminArchive.replace.why.originalsMissing',
    unreadable: 'adminArchive.replace.why.unreadable',
    'wrong-type': 'adminArchive.replace.why.wrongType',
    'zip-entry': 'adminArchive.replace.why.zipEntry',
    'scan-failed': 'adminArchive.replace.why.scanFailed',
    'no-series': 'adminArchive.replace.why.noSeries',
    'several-series': 'adminArchive.replace.why.severalSeries',
    'layer-missing': 'adminArchive.replace.why.layerMissing',
    'layer-busy': 'adminArchive.replace.why.layerBusy',
    'import-refused': 'adminArchive.replace.why.importRefused',
};

/** The states whose item may be removed: no computer reads it. */
const REMOVABLE: ReadonlySet<ReplaceRowPort['state']> = new Set<ReplaceRowPort['state']>(['queued', 'failed']);

function intentsOf(app: ArchiveHostPort | null) {
    return app?.content.imagery?.intents;
}

/** The words of an item under way (a version waiting without its id says it is being made). */
const UNDER_WAY: Readonly<Record<'reading' | 'scanned' | 'waiting', AdminArchiveReplaceKey>> = {
    reading: 'adminArchive.replace.state.reading',
    scanned: 'adminArchive.replace.state.scanned',
    waiting: 'adminArchive.replace.state.scanned',
};

/** The Imagery store's feed of the card, or null (no app, a store without it, a chunk that did not load). */
async function replaceFeedOf(app: ArchiveHostPort | null): Promise<ReplaceFeedPort | null> {
    const intents = intentsOf(app);
    if (intents?.localReplace === undefined) {
        return null;
    }
    try {
        return await intents.localReplace();
    } catch {
        return null;
    }
}

export class HcmLocalReplace extends LitElement {
    static override readonly properties = {
        app: { attribute: false },
        layerId: { attribute: false },
        versionId: { attribute: false },
        locale: { type: String },
        view: { state: true },
        computer: { state: true },
        text: { state: true },
    };

    static override readonly styles = archiveStyles;

    declare app: ArchiveHostPort | null;
    declare locale: UiLocale;
    declare view: ReplaceViewPort | null;
    declare versionId: string | undefined;
    declare layerId: string;
    declare computer: string;
    /** What the owner pasted, kept until it is queued. */
    declare text: string;
    #feed: ReplaceFeedPort | null = null;
    #unsubscribe: (() => void) | null = null;
    #attempt = 0;

    constructor() {
        super();
        this.app = null;
        this.layerId = '';
        this.locale = DEFAULT_LOCALE;
        this.computer = '';
        this.view = null;
        this.text = '';
    }

    override connectedCallback(): void {
        super.connectedCallback();
        if (this.hasUpdated) {
            void this.#follow();
        }
    }

    override disconnectedCallback(): void {
        super.disconnectedCallback();
        this.#leave();
    }

    protected override willUpdate(changed: PropertyValues): void {
        if (changed.has('layerId')) {
            this.text = '';
        }
        if (changed.has('app')) {
            void this.#follow();
        }
    }

    #t(key: AdminArchiveReplaceKey, params?: Readonly<Record<string, string>>): string {
        return translateAdminArchiveReplace(this.locale, key, params);
    }

    async #follow(): Promise<void> {
        this.#leave();
        const attempt = this.#attempt;
        const feed = await replaceFeedOf(this.app);
        if (feed === null || attempt !== this.#attempt) {
            return;
        }
        feed.start();
        this.#feed = feed;
        this.view = feed.state;
        this.#unsubscribe = feed.subscribe((state) => {
            this.view = state;
        });
    }

    #leave(): void {
        this.#attempt += 1;
        this.computer = '';
        this.view = null;
        this.#unsubscribe?.();
        this.#feed?.stop();
        this.#unsubscribe = null;
        this.#feed = null;
    }

    override render(): TemplateResult {
        return html`<section data-local-replace>
            ${
                this.layerId
                    ? html`<h3>${contentText(this.locale, 'adminContent.missingSheets.add')}</h3>`
                    : html`<h4>${this.#t('adminArchive.replace.title')}</h4>`
            }
            <p class="note">
                ${this.layerId ? contentText(this.locale, 'adminContent.missingSheets.seriesZip') : this.#t('adminArchive.replace.intro')}
            </p>
            ${this.view === null ? EMPTY : this.#body(this.view)}
        </section>`;
    }

    #body(view: ReplaceViewPort): TemplateResult {
        if (view.status === 'error') {
            return errorTemplate(this.locale, view.failure, () => this.#feed?.intents.retry());
        }
        const rows = this.layerId ? view.rows.filter((row) => row.layerId === this.layerId) : view.rows;
        return html`${this.#form(view)} ${view.status === 'loading' ? loadingTemplate(this.locale) : this.#rows(rows)}`;
    }

    #form(view: ReplaceViewPort): TemplateResult {
        const disconnected = this.computer !== '' && !view.computers.includes(this.computer);
        return html`${this.layerId ? EMPTY : this.#computer(view, disconnected)} ${this.layerId ? this.#path() : this.#batch()}
            <div class="actions">
                <hcm-button
                    variant="filled"
                    icon="schedule"
                    data-replace-queue
                    ?disabled=${view.queueing || disconnected}
                    @click=${() => {
                        void this.#queue();
                    }}
                    >${this.#t('adminArchive.replace.queue')}</hcm-button
                >
            </div>
            <div role="status">${this.#outcome(view.outcome)}</div>
            <div role="alert">${this.#refusal(view)}</div>`;
    }

    #computer(view: ReplaceViewPort, disconnected: boolean): TemplateResult {
        return html`<div class="field">
            <label for="computer">${this.#t('adminArchive.replace.computer')}</label>
            <select
                id="computer"
                @change=${(event: Event) => {
                    this.computer = (event.currentTarget as HTMLSelectElement).value;
                }}
            >
                <option value="">${this.#t('adminArchive.replace.anyComputer')}</option>
                ${
                    disconnected
                        ? html`<option value=${this.computer} selected disabled>
                              ${this.#t('adminArchive.replace.disconnected', { computer: this.computer })}
                          </option>`
                        : EMPTY
                }
                ${view.computers.map((host) => html`<option value=${host} .selected=${host === this.computer}>${host}</option>`)}
            </select>
        </div>`;
    }

    #path(): TemplateResult {
        return html`<div class="field">
            <label for="path">${contentText(this.locale, 'adminContent.missingSheets.zipPath')}</label>
            <input
                id="path"
                .value=${this.text}
                @input=${(event: Event) => {
                    this.text = (event.currentTarget as HTMLInputElement).value;
                }}
            />
        </div>`;
    }

    #batch(): TemplateResult {
        return html`<div class="field">
            <label for="rows">${this.#t('adminArchive.replace.label')}</label>
            <textarea
                id="rows"
                rows="5"
                spellcheck="false"
                data-replace-rows
                .value=${this.text}
                @input=${(event: Event) => {
                    this.text = (event.currentTarget as HTMLTextAreaElement).value;
                }}
            ></textarea>
        </div>`;
    }

    #refusal(view: ReplaceViewPort): TemplateResult {
        return view.refusal === null ? EMPTY : html`<p class="alert">${noticeOf(this.locale, view.refusal)}</p>`;
    }

    async #queue(): Promise<void> {
        const rows = this.layerId ? [this.layerId, this.text.replaceAll(/[\t\r\n]/g, ' ')].join('\t') : this.text;
        if (await this.#feed?.intents.queue(rows, this.layerId ? undefined : this.computer, this.versionId)) {
            this.text = '';
        }
    }

    #said(outcome: ReplaceOutcomePort): string {
        switch (outcome.kind) {
            case 'queued':
                return this.#t('adminArchive.replace.queued', { count: count(this.locale, outcome.count) });
            case 'badLines':
                return this.#t('adminArchive.replace.badLines', { lines: outcome.lines.join(', ') });
            case 'tooMany':
                return this.#t('adminArchive.replace.tooMany', { count: count(this.locale, outcome.count) });
            case 'empty':
                return this.#t('adminArchive.replace.empty');
        }
    }

    #outcome(outcome: ReplaceOutcomePort | null): TemplateResult {
        if (outcome === null) {
            return html``;
        }
        const tone = outcome.kind === 'queued' ? 'note' : 'alert';
        return html`<p data-replace-outcome=${outcome.kind} class=${tone}>${this.#said(outcome)}</p>`;
    }

    #rows(rows: readonly ReplaceRowPort[]): TemplateResult {
        if (rows.length === 0) {
            return html`<p class="note" data-state="no-replacements">${this.#t('adminArchive.replace.none')}</p>`;
        }
        return html`<ul class="rows">
            ${rows.map((row) => html`<li data-replace=${row.id} data-replace-state=${row.state}>${this.#row(row)}</li>`)}
        </ul>`;
    }

    #row(row: ReplaceRowPort): TemplateResult {
        return html`<span class="row-title">${row.layerId}</span>
            <span class="row-detail">${row.path}</span>
            <span class="row-detail">${this.#state(row)}</span>
            ${REMOVABLE.has(row.state) ? this.#remove(row) : EMPTY}`;
    }

    /** Remove (2026-12-07), on an item no computer reads: one queued for a computer that never asks no longer holds its layer. */
    #remove(row: ReplaceRowPort): TemplateResult {
        return html`<hcm-button
            variant="text"
            icon="delete"
            data-replace-remove=${row.id}
            aria-label=${this.#t('adminArchive.replace.removeLabel', { layer: row.layerId })}
            @click=${() => {
                void this.#feed?.intents.remove(row.id);
            }}
            >${this.#t('adminArchive.replace.remove')}</hcm-button
        >`;
    }

    /** Where the item is, in words; a version waiting is a link to its page. */
    #state(row: ReplaceRowPort): TemplateResult {
        if (row.state === 'waiting' && row.versionId !== null) {
            const href = '#/imagery/version/' + encodeURIComponent(row.versionId);
            return html`<a class="external" href=${href}>${this.#t('adminArchive.replace.state.waiting')}</a>`;
        }
        return html`${this.#stateText(row)}`;
    }

    #stateText(row: ReplaceRowPort): string {
        if (row.state === 'failed') {
            return this.#t('adminArchive.replace.state.failed', { why: this.#t(WHY[row.reason ?? 'scan-failed']) });
        }
        return row.state === 'queued' ? this.#queuedText(row) : this.#t(UNDER_WAY[row.state]);
    }

    #queuedText(row: ReplaceRowPort): string {
        if (row.addsSheets) {
            return contentText(this.locale, 'adminContent.imagery.wait.archiveHolderAway');
        }
        return row.machine === null
            ? this.#t('adminArchive.replace.state.queuedAny')
            : this.#t('adminArchive.replace.state.queued', { computer: row.machine });
    }
}
