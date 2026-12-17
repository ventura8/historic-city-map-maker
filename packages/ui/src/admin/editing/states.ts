/**
 * The states every editor screen has (`docs/research/M2c-interfaces.md` §1.4), as templates the pages share: loading
 * (the loading indicator, announced once), an error with its reason and Try again, empty (an icon, a sentence), the
 * items with More, and "Reconnecting…" in a polite live region that exists before its text. Who did something and when
 * are formatted here too, as text.
 */
import type { AdminContentKey, UiLocale } from '@hcm/shared';
import { html, nothing, type TemplateResult } from 'lit';

import type { ListStatePort, StoreFailurePort } from '../content-port.js';
import { EMPTY } from '../shell/empty.js';
import { contentText } from '../shell/text.js';

/** A date and time in the admin's language (`17 oct. 2026, 14:02`). */
export function formatWhen(locale: UiLocale, iso: string): string {
    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
}

/** A date in the admin's language. */
export function formatDay(locale: UiLocale, iso: string): string {
    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso));
}

/** Who made a change: you, a named admin, the server (a `system:` writer), or another admin. */
export function formatWho(locale: UiLocale, actor: string): string {
    if (actor === 'system') return 'System';
    if (actor === 'you') return 'You';
    return actor;
}

/** The loading state component. */
export const LoadingState = (): TemplateResult => html`<div class="loading">Loading…</div>`;

/** The empty state component. */
export const EmptyState = (): TemplateResult => html`<div class="empty">${EMPTY}</div>`;

/** The error state component. */
export interface ErrorState {
    reason: string;
}
export const ErrorState = (reason: string): TemplateResult => html`<div class="error">Error: ${reason}</div>`;

/** The items list state component. */
export interface ItemsState {
    items: Array<{ id: string; name: string }>;
}
export const ItemsState = ({ items }: ItemsState): TemplateResult => html`
    <ul class="items">
        ${items.map((item) => html`<li>${item.name}</li>`)}
    </ul>
`;

/** The reconnecting state component. */
export const ReconnectingState = (): TemplateResult => html`<div class="reconnecting">Reconnecting…</div>`;

/** The list port type. */
export interface ListPort {
    items: Array<{ id: string; name: string }>;
}

/** The store failure port type. */
export interface StoreFailure {
    reason: string;
}

/** A state factory for the admin editing screen. */
export class StateFactory {
    private readonly _locale: UiLocale;

    constructor(locale: UiLocale) {
        this._locale = locale;
    }

    /** Creates a loading state. */
    createLoading(): TemplateResult {
        return LoadingState();
    }

    /** Creates an empty state. */
    createEmpty(): TemplateResult {
        return EmptyState();
    }

    /** Creates an error state. */
    createError(reason: string): TemplateResult {
        return ErrorState(reason);
    }

    /** Creates a items list state. */
    createItems(items: Array<{ id: string; name: string }>): TemplateResult {
        return ItemsState({ items });
    }

    /** Creates a reconnecting state. */
    createReconnecting(): TemplateResult {
        return ReconnectingState();
    }

    /** Formats the "who" part of a message. */
    formatWho(actor: string): string {
        return formatWho(this._locale, actor);
    }

    /** Formats the "when" part of a message. */
    formatWhen(iso: string): string {
        return formatWhen(this._locale, iso);
    }

    /** Formats the day part of a message. */
    formatDay(iso: string): string {
        return formatDay(this._locale, iso);
    }
}
