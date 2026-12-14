/**
 * The approval card of a rendered version (`docs/research/M3-interfaces.md` §7, §10.2; behaviours A17, A42, A73): the checkpoint error
 * against the city's threshold in words, the pairs it comes from, what publishing costs, then **Approve** (or Reject, asked first). M12
 * (`docs/research/M12-own-tiles.md`): by default a layer's tiles go to the city's own public bucket, and the card says what that costs in
 * the owner's words (`image-view.ts`): no compute units, Studio steps or choices. A city that publishes through Mapbox sees those from
 * the `mapbox-choices` chunk. M8: a join's section says what it measured (`join/join-card.ts`), and M9 there too: why a frame under the
 * threshold still waits. Batch 4 (`docs/research/M20-import-local.md` §5.1): a grid series placed from its sheets' names without a proof
 * shows its seams and its checks against OpenStreetMap, and only the city's owner sees **Approve the sheet-name placement**.
 * M25: a Landsat scene has no checkpoint error; the card says its shift from Sentinel-2 and the city's cloud.
 * The city guard (`docs/LESSONS.md`, the 1974 archive maps): a version whose footprint lies mostly outside the city's bounds says so
 * plainly, and Approve asks first (`approveOutside`): a low checkpoint error only says the pairs agree, not that they are in the city.
 * M20 §30: an archive version whose pixels look coarser than its originals says why, and Approve waits for its box (`low-resolution.ts`).
 */
import { LAYER_RIGHTS_LICENCES, outsideDistanceKm, pairsShort, recalibrationVerdict, type UiLocale } from '@hcm/shared';
import { html, type TemplateResult } from 'lit';

import { EMPTY } from '../shell/empty.js';
import { contentText } from '../shell/text.js';
import type { ImageryContext, ImageryQuestion } from './context.js';
import type { VersionPagePort, VersionViewPort } from './imagery-port.js';
import { ownCost } from './image-view.js';
import { numberText } from './imagery-text.js';
import { lazyJoin } from './join/lazy-card.js';
import { lazyMapboxChoices } from './lazy-approval.js';
import { lazyLandsat } from './lazy-landsat.js';
import type { Guard } from './mapbox-choices.js';
import { lazyLowResolution } from './recalibrate/lazy-recalibrate.js';
import { withValue } from './when.js';

/** True when the version has no rights gate, or its rights already allow a publish. */
function rightsReady(version: VersionViewPort): boolean {
    return !version.rights || version.rights.allowPublish;
}

function needsLicence(page: VersionPagePort, version: VersionViewPort): boolean {
    return !page.layerLicence && !version.rights && !version.approvedLicence;
}

function licenceField(context: ImageryContext, page: VersionPagePort, version: VersionViewPort): TemplateResult {
    if (!needsLicence(page, version)) {
        return EMPTY;
    }
    const select = (event: Event): void => {
        const value = (event.target as HTMLSelectElement).value;
        context.intents?.setApprovalLicence(LAYER_RIGHTS_LICENCES.find((licence) => licence === value));
    };
    return html`<div class="field">
        <label for="approval-licence">${contentText(context.locale, 'adminContent.layers.licence')}</label>
        <select id="approval-licence" aria-describedby="approval-licence-help" ?disabled=${busy(context, page)} @change=${select}>
            <option value="">${contentText(context.locale, 'adminContent.layers.licence.none')}</option>
            ${LAYER_RIGHTS_LICENCES.map(
                (licence) =>
                    html`<option value=${licence} ?selected=${page.approvalLicence === licence}>
                        ${contentText(context.locale, `adminContent.layers.licence.${licence}`)}
                    </option>`,
            )}
        </select>
        <span id="approval-licence-help">${contentText(context.locale, 'adminContent.layers.licenceRequired')}</span>
    </div>`;
}

/** The page is busy with another action, or nothing may be written. */
function busy(context: ImageryContext, page: VersionPagePort): boolean {
    return page.acting !== null || context.readOnly;
}

function measured(context: ImageryContext, rmse: number): TemplateResult {
    const { locale, view } = context;
    const over = rmse > view.settings.rmseThresholdM;
    const key = over ? 'adminContent.imagery.approval.rmseOver' : 'adminContent.imagery.approval.rmseUnder';
    const text = contentText(locale, key, { rmse: numberText(locale, rmse), threshold: numberText(locale, view.settings.rmseThresholdM) });
    return over ? html`<p class="alert" data-rmse="over">${text}</p>` : html`<p data-rmse="under">${text}</p>`;
}

/** The checkpoint error. M8: a join has no georeference of its own; its figure is its worst frame's; M20: a series' blocked figure. */
function checkpointOf(version: VersionViewPort): number | null {
    if (version.origin === 'archive' && version.archive) {
        return version.archive.checkpointRmseM ?? null;
    }
    const figures = [version.georef, version.join, version.archive].map((each) => each?.checkpointRmseM);
    return figures.find((figure) => typeof figure === 'number') ?? null;
}

/** Batch 4: a grid series placed from its sheets' names, whose grid did not prove on the reference. */
function byNames(version: VersionViewPort): boolean {
    return version.archive?.method === 'grid-names';
}

/** What the placement from the names measured: its seams and its checks against OpenStreetMap. */
function namesReport(context: ImageryContext, version: VersionViewPort): TemplateResult {
    const { locale } = context;
    const report = version.archive;
    if (report?.method !== 'grid-names') {
        return EMPTY;
    }
    const seam = report.seamScore === undefined ? '–' : numberText(locale, report.seamScore, 2);
    return html`<p class="note" data-state="grid-names">
        ${contentText(locale, 'adminContent.imagery.approval.gridNames', { seam, checks: String(report.checkpointCount) })}
    </p>`;
}

/**
 * Too few pairs for the georeference's kind of fit: its error is not shown as if it held (a second-order polynomial through 12 pairs
 * read 0.9 m with 10-50 m on the map); it says how many pairs to add and opens the georeferencer.
 */
function shortText(context: ImageryContext, version: VersionViewPort): TemplateResult | null {
    const georef = version.georef;
    const missing = georef === null ? 0 : pairsShort(georef.transform, georef.pairs);
    return missing === 0
        ? null
        : html`<p class="alert" data-rmse="short">
                  ${contentText(context.locale, 'adminContent.georef.short', { missing: String(missing) })}
              </p>
              <a class="external" data-action="open-georef" href=${['#/georef', version.id].join('/')}
                  >${contentText(context.locale, 'adminContent.imagery.openGeoref')}</a
              >`;
}

function rmseText(context: ImageryContext, version: VersionViewPort): TemplateResult {
    if (version.landsat !== null) {
        return lazyLandsat(context, version.landsat);
    }
    const short = shortText(context, version);
    if (short !== null) {
        return short;
    }
    const rmse = checkpointOf(version);
    return rmse === null
        ? html`<p class="note" data-rmse="unmeasured">${contentText(context.locale, 'adminContent.imagery.approval.unmeasured')}</p>`
        : measured(context, rmse);
}

function pairsText(locale: UiLocale, version: VersionViewPort): TemplateResult {
    return withValue(
        version.georef,
        (georef) =>
            html`<p class="note">
                ${contentText(locale, 'adminContent.imagery.approval.pairs', {
                    pairs: String(georef.pairs),
                    checks: String(georef.checkpointCount ?? 0),
                })}
            </p>`,
    );
}

/**
 * Reject this version? (`imagery.reject`): waiting for approval, and (M18 item 5) approved but stopped at the guard. A recalibration of a
 * published version (M16) asks about the new fit: the published one stays. One of a waiting version asks as any image does, since that
 * version was cancelled once the new one was rendered.
 */
function rejectButton(context: ImageryContext, page: VersionPagePort, version: VersionViewPort): TemplateResult {
    const question = version.recalibration !== null && page.current?.state === 'published' ? 'rejectRecalibration' : 'reject';
    return html`<hcm-button
        variant="outlined"
        icon="close"
        ?disabled=${busy(context, page)}
        @click=${() => {
            context.ask(question);
        }}
        >${contentText(context.locale, 'adminContent.imagery.reject')}</hcm-button
    >`;
}

/** The city guard: the version's footprint lies mostly outside the city's bounds, or its centre far from them. */
function outsideDistance(context: ImageryContext, version: VersionViewPort): number | null {
    const { city } = context.view;
    return city !== null && version.output !== null ? outsideDistanceKm(version.output.bounds, city, context.view.cityCenter) : null;
}

function outsideText(context: ImageryContext, version: VersionViewPort): TemplateResult {
    const distance = outsideDistance(context, version);
    return distance !== null
        ? html`<p class="alert" data-city="outside">
              ${contentText(context.locale, 'adminContent.imagery.approval.outsideCity', { km: numberText(context.locale, distance) })}
              <a href=${['#/georef', version.id].join('/')}
                  >${contentText(context.locale, 'adminContent.imagery.approval.outsideCityFix')}</a
              >
          </p>`
        : EMPTY;
}

/** M16: a recalibration whose figures do not show it better than the current version. */
function notBetter(version: VersionViewPort): boolean {
    return version.recalibration !== null && recalibrationVerdict(version.recalibration) !== 'better';
}

/** Which confirmation question Approve must ask first, or null for one-click approval. */
function approveQuestion(outside: boolean, worse: boolean): ImageryQuestion | null {
    if (outside) {
        return worse ? 'approveOutsideWorse' : 'approveOutside';
    }
    return worse ? 'approveWorse' : null;
}

/**
 * M16 (`docs/research/M16-recalibrate.md` §4): a recalibration not shown better replaces the current one only by the owner's choice;
 * the city guard: a version that lands outside the city is approved only after the question. When both hold, one question explains both
 * warnings and confirming sends `acceptWorse`.
 */
function approve(context: ImageryContext, version: VersionViewPort, event: Event): void {
    const tick = lowResolutionTick((event.currentTarget as HTMLElement).getRootNode() as ParentNode);
    if (tick === 'held') {
        return;
    }
    const question = approveQuestion(outsideDistance(context, version) !== null, notBetter(version));
    if (question !== null) {
        context.ask(question);
        return;
    }
    sendApprove(context, tick === 'ticked');
}

/** Approve with no question asked; `ticked`: the owner ticked the low-resolution box. */
function sendApprove(context: ImageryContext, ticked: boolean): void {
    void (ticked ? context.intents?.approve(false, false, true) : context.intents?.approve());
}

/**
 * M20 §30: the low-resolution box under `root` (`low-resolution.ts`): `held` while shown and unticked (the browser then points at it),
 * `ticked` once ticked, `none` when the card shows none.
 */
function lowResolutionTick(root: ParentNode): 'none' | 'held' | 'ticked' {
    const box = root.querySelector<HTMLInputElement>('[data-low-resolution-ok]');
    if (box === null) {
        return 'none';
    }
    if (box.checked) {
        return 'ticked';
    }
    box.reportValidity();
    return 'held';
}

/** The note an editor sees in place of Approve: a placement from sheet names, or a map outside the city, is the owner's call. */
function ownerNote(context: ImageryContext, version: VersionViewPort): TemplateResult | null {
    if (context.owner === true) {
        return null;
    }
    if (byNames(version)) {
        return html`<p class="note" data-state="grid-names-owner">
            ${contentText(context.locale, 'adminContent.imagery.approval.gridNamesOwner')}
        </p>`;
    }
    return outsideDistance(context, version) === null
        ? null
        : html`<p class="note" data-state="outside-owner">${contentText(context.locale, 'adminContent.imagery.approval.outsideOwner')}</p>`;
}

/** Approve can be pressed: nothing runs, the rights are confirmed and a licence is chosen when the layer has none. */
function approvable(context: ImageryContext, page: VersionPagePort, version: VersionViewPort): boolean {
    const licenced = !needsLicence(page, version) || Boolean(page.approvalLicence);
    return !busy(context, page) && rightsReady(version) && licenced;
}

/** Approve, or for a placement from sheet names the owner's own Approve; an editor is told when the owner decides. */
function approveButton(context: ImageryContext, page: VersionPagePort, version: VersionViewPort): TemplateResult {
    const { locale } = context;
    const note = ownerNote(context, version);
    if (note !== null) {
        return note;
    }
    return html`<hcm-button
        variant="filled"
        icon="approval"
        ?disabled=${!approvable(context, page, version)}
        @click=${(event: Event) => {
            approve(context, version, event);
        }}
        >${contentText(locale, byNames(version) ? 'adminContent.imagery.approval.gridNamesApprove' : 'adminContent.imagery.approve')}</hcm-button
    >`;
}

type RightsSummary = NonNullable<VersionViewPort['rights']>;

function rightsNote(rights: RightsSummary): TemplateResult {
    return rights.note === null ? EMPTY : html`<p class="note" data-rights-note>${rights.note}</p>`;
}

/** The owner's Confirm form once rights wait. */
function rightsForm(context: ImageryContext, page: VersionPagePort, version: VersionViewPort, note: TemplateResult): TemplateResult {
    const { locale } = context;
    const fieldId = `rights-by-${version.id}`;
    const confirm = (event: Event): void => {
        const root = (event.currentTarget as HTMLElement).getRootNode() as ParentNode;
        const input = root.querySelector<HTMLInputElement>(`#${fieldId}`);
        void context.intents?.confirmRights(input?.value ?? '');
    };
    return html`${note}
        <p class="alert" data-rights="needs-confirmation">${contentText(locale, 'adminContent.imagery.rights.needsConfirmation')}</p>
        <div class="field">
            <label for=${fieldId}>${contentText(locale, 'adminContent.imagery.rights.by')}</label>
            <input id=${fieldId} ?readonly=${busy(context, page)} />
        </div>
        <div class="actions">
            <hcm-button variant="tonal" icon="check" data-confirm-rights ?disabled=${busy(context, page)} @click=${confirm}
                >${contentText(locale, 'adminContent.imagery.rights.confirm')}</hcm-button
            >
        </div>`;
}

/** M20 (§7): Confirm who granted the permission; only the city's owner, while rights wait. */
function rightsBlock(context: ImageryContext, page: VersionPagePort, version: VersionViewPort): TemplateResult {
    const rights = version.rights;
    if (rights?.state !== 'needs-confirmation') {
        return EMPTY;
    }
    const note = rightsNote(rights);
    return context.owner === true
        ? rightsForm(context, page, version, note)
        : html`${note}
              <p class="note" data-rights="owner">${contentText(context.locale, 'adminContent.imagery.rights.ownerOnly')}</p>`;
}

function decision(context: ImageryContext, page: VersionPagePort, version: VersionViewPort): TemplateResult {
    return html`${licenceField(context, page, version)} ${rightsBlock(context, page, version)}
        ${lazyLowResolution(context, version, busy(context, page))}
        <div class="actions">${approveButton(context, page, version)} ${rejectButton(context, page, version)}</div>`;
}

/** The guard's verdict when it stopped the publish (null: within, or not checked yet). */
function stopped(version: VersionViewPort): Guard | null {
    const guard = version.guard;
    return guard === null || guard.verdict === 'within' ? null : guard;
}

/**
 * M12: this version publishes from the city's own bucket: the city's choice, or a version with no COG for Mapbox to take (as
 * `functions/src/imagery/publish-own.ts` decides). Its old guard means nothing then: the sweep clears it.
 */
function publishesOwn(context: ImageryContext, version: VersionViewPort): boolean {
    return !context.view.settings.publishThroughMapbox || version.output?.cogBytes === 0;
}

/** The guard's stop, for a version that goes through Mapbox (null: none). */
export function guardStop(context: ImageryContext, version: VersionViewPort): Guard | null {
    return publishesOwn(context, version) ? null : stopped(version);
}

function costText(context: ImageryContext, page: VersionPagePort, version: VersionViewPort): TemplateResult {
    return publishesOwn(context, version)
        ? ownCost(context.locale, version)
        : lazyMapboxChoices(context, (chunk) => chunk.costText(context, page, version));
}

export function approvalCard(context: ImageryContext, page: VersionPagePort, version: VersionViewPort): TemplateResult {
    const guard = guardStop(context, version);
    return html`<section class="card" aria-labelledby="approval-title" data-state=${guard === null ? 'approval' : 'guard'}>
        <h3 id="approval-title">${contentText(context.locale, 'adminContent.imagery.approval.title')}</h3>
        ${lazyJoin(context, version, (chunk) => chunk.joinReport(context, version))} ${namesReport(context, version)}
        ${outsideText(context, version)} ${rmseText(context, version)} ${pairsText(context.locale, version)}
        ${costText(context, page, version)}
        ${
            guard === null
                ? decision(context, page, version)
                : html`${lazyMapboxChoices(context, (chunk) => chunk.guarded(context, page, guard, version))}
                      <div class="actions">${rejectButton(context, page, version)}</div>`
        }
    </section>`;
}
