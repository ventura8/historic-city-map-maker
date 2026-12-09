/**
 * The photos page's dialogs (`docs/research/M2c-interfaces.md` §9.5, §1.5): the delete confirmation (one photo by its
 * title, or the count; what follows: it leaves the public map within about a minute and can be brought back from
 * History), the skipped photos of the last bulk action ("See why"), and Author, source and licence for the selection
 * (an empty field stays as it is).
 */
import type { FirestoreLicense, UiLocale } from '@hcm/shared';
import { html, type TemplateResult } from 'lit';

import { textOf } from './editor-fields.js';
import { LICENSE_ORDER, licenseText, partId, photoHref, photoText, skipText } from './photo-text.js';
import type { BulkReportPort, PhotosViewState, StickyPort } from './photos-port.js';

export function deleteDialog(
    locale: UiLocale,
    confirm: PhotosViewState['confirm'],
    handlers: { readonly confirm: () => void; readonly cancel: () => void },
): TemplateResult {
    const { ids, title } = confirm ?? { ids: [], title: null };
    const headline =
        title === null
            ? photoText(locale, 'adminContent.photos.delete.titleMany', { count: String(ids.length) })
            : photoText(locale, 'adminContent.photos.delete.titleOne', { title });
    return html`<hcm-confirm-dialog
        destructive
        .open=${confirm !== null}
        .headline=${headline}
        .body=${photoText(locale, 'adminContent.photos.delete.body')}
        .confirmLabel=${photoText(locale, 'adminContent.photos.delete.confirm')}
        .cancelLabel=${photoText(locale, 'adminContent.photos.delete.cancel')}
        @hcm-confirm=${handlers.confirm}
        @hcm-cancel=${handlers.cancel}
    ></hcm-confirm-dialog>`;
}

export function reportDialog(locale: UiLocale, report: BulkReportPort | null, close: () => void): TemplateResult {
    return html`<hcm-dialog
        class="report"
        .open=${report !== null}
        .headline=${photoText(locale, 'adminContent.photos.report.title')}
        .closeLabel=${photoText(locale, 'adminContent.photos.report.close')}
        @hcm-close=${close}
    >
        <p>${photoText(locale, 'adminContent.photos.report.intro')}</p>
        <ul class="skipped">
            ${(report?.skipped ?? []).map((skip) => html`<li><a href=${photoHref(skip.id)}>${skipText(locale, skip)}</a></li>`)}
        </ul>
    </hcm-dialog>`;
}

/** The fields of the Author, source and licence form; `keep` leaves the licence as it is. */
export function stickyFrom(form: HTMLFormElement): StickyPort {
    const data = new FormData(form);
    const value = (name: string): string => {
        const entry = data.get(name);
        return typeof entry === 'string' ? entry : '';
    };
    const text = (name: string): string | undefined => textOf(value(name));
    const license = value('license');
    return {
        author: text('author'),
        sourceLabel: text('sourceLabel'),
        sourceUrl: text('sourceUrl'),
        rightsHolder: text('rightsHolder'),
        license: license === 'keep' || license === '' ? undefined : (license as FirestoreLicense),
    };
}

type StickyTextField = 'author' | 'sourceLabel' | 'sourceUrl' | 'rightsHolder';

interface StickyDialogConfig {
    readonly locale: UiLocale;
    readonly open: boolean;
    readonly className: string;
    readonly prefix: string;
    readonly headline: string;
    readonly intro: string;
    readonly emptyLicense: string;
    readonly submitLabel: string;
    readonly values: StickyPort;
    readonly submit: (fields: StickyPort) => void;
    readonly close: () => void;
}

function stickyDialog(config: StickyDialogConfig): TemplateResult {
    const { locale, prefix, values } = config;
    const onSubmit = (event: SubmitEvent): void => {
        event.preventDefault();
        config.submit(stickyFrom(event.currentTarget as HTMLFormElement));
    };
    const press = (event: Event): void => {
        (event.currentTarget as HTMLElement).closest('hcm-dialog')?.querySelector('form')?.requestSubmit();
    };
    const field = (name: StickyTextField, type = 'text'): TemplateResult =>
        html`<div class="field">
            <label for=${partId(prefix, name)}>${photoText(locale, `adminContent.photos.field.${name}`)}</label>
            <input
                id=${partId(prefix, name)}
                name=${name}
                type=${type}
                maxlength=${type === 'url' ? 2048 : 200}
                .value=${values[name] ?? ''}
            />
        </div>`;
    return html`<hcm-dialog
        class=${config.className}
        .open=${config.open}
        .headline=${config.headline}
        .closeLabel=${photoText(locale, 'adminContent.photos.setFields.cancel')}
        @hcm-close=${config.close}
    >
        <form class="dialog-form" @submit=${onSubmit} novalidate>
            <p>${config.intro}</p>
            ${field('author')}
            <div class="field">
                <label for=${partId(prefix, 'license')}>${photoText(locale, 'adminContent.photos.field.license')}</label>
                <select id=${partId(prefix, 'license')} name="license" .value=${values.license ?? 'keep'}>
                    <option value="keep" ?selected=${values.license === undefined}>${config.emptyLicense}</option>
                    ${LICENSE_ORDER.map(
                        (license) =>
                            html`<option value=${license} ?selected=${values.license === license}>${licenseText(locale, license)}</option>`,
                    )}
                </select>
            </div>
            ${field('rightsHolder')} ${field('sourceLabel')} ${field('sourceUrl', 'url')}
        </form>
        <hcm-button slot="actions" variant="text" @click=${config.close}
            >${photoText(locale, 'adminContent.photos.setFields.cancel')}</hcm-button
        >
        <hcm-button slot="actions" variant="filled" @click=${press}>${config.submitLabel}</hcm-button>
    </hcm-dialog>`;
}

export function setFieldsDialog(
    locale: UiLocale,
    open: { readonly count: number } | null,
    handlers: { readonly apply: (fields: StickyPort) => void; readonly close: () => void },
): TemplateResult {
    return stickyDialog({
        locale,
        open: open !== null,
        className: 'set-fields',
        prefix: 'bulk',
        headline: photoText(locale, 'adminContent.photos.setFields.title'),
        intro: photoText(locale, 'adminContent.photos.setFields.intro', { count: String(open?.count ?? 0) }),
        emptyLicense: photoText(locale, 'adminContent.photos.license.keep'),
        submitLabel: photoText(locale, 'adminContent.photos.setFields.apply'),
        values: {},
        submit: handlers.apply,
        close: handlers.close,
    });
}

export function defaultsDialog(
    locale: UiLocale,
    open: boolean,
    sticky: StickyPort,
    handlers: { readonly save: (fields: StickyPort) => void; readonly close: () => void },
): TemplateResult {
    return stickyDialog({
        locale,
        open,
        className: 'edit-defaults',
        prefix: 'defaults',
        headline: photoText(locale, 'adminContent.photos.defaults.title'),
        intro: photoText(locale, 'adminContent.photos.defaults.intro'),
        emptyLicense: photoText(locale, 'adminContent.photos.license.none'),
        submitLabel: photoText(locale, 'adminContent.photos.defaults.save'),
        values: sticky,
        submit: handlers.save,
        close: handlers.close,
    });
}
