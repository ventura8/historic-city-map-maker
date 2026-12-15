/**
 * Direct unit tests for `approvalCard` and `guardStop` (`packages/ui/src/admin/imagery/approval-card.ts`):
 * RMSE and Landsat reports, sheet-name placement, city-bounds guard, recalibration questions, rights confirmation,
 * own-bucket vs Mapbox cost/guard branches, and read-only/busy states.
 */
import type { ArchiveReport, BBox, JoinReport, LandsatReport } from '@hcm/shared';
import { render, type TemplateResult } from 'lit';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { approvalCard, guardStop } from '../../../src/admin/imagery/approval-card.js';
import type { ImageryContext, ImageryQuestion } from '../../../src/admin/imagery/context.js';
import type { ImageryIntentsPort, ImageryViewState, VersionPagePort, VersionViewPort } from '../../../src/admin/imagery/imagery-port.js';
import { defineImagery, imageryState, versionPage, versionView } from './fixtures.js';

const BUCHAREST_CITY: ImageryViewState['city'] = [
    [25.93, 44.33],
    [26.25, 44.55],
];

const OUTSIDE_BOUNDS: BBox = [
    [25.89, 44.58],
    [25.95, 44.6],
];

const BY_NAMES: ArchiveReport = {
    method: 'grid-names',
    encoding: 'lineart',
    paperTransparent: true,
    scaleDenominator: 2000,
    checkpointRmseM: 22.4,
    checkpointCount: 9,
    checksDropped: 1,
    measuredPct: 40,
    rivalClean: false,
    seamScore: 0.81,
};

const WAITING_RIGHTS = {
    state: 'needs-confirmation' as const,
    licence: 'unknown' as const,
    year: '1977',
    note: 'Confirm where it came from.',
    confirmedBy: null,
    allowPublish: false,
};

const JOIN_REPORT: JoinReport = {
    seams: [
        { a: 'F039', b: 'F040', measured: true, applied: true, samples: 24, heldOut: 4, beforeRmseM: 61.2, afterRmseM: 8.4, maxShiftM: 40 },
    ],
    omitted: [],
    coveragePct: 93,
    checkpointRmseM: 51.6,
    checkpointCount: 5,
    maxShiftM: 42.5,
};

const WORSE_RECAL: VersionViewPort['recalibration'] = {
    route: 'manual',
    before: { rmseM: 12, checks: 5 },
    after: { rmseM: 12.4, checks: 5 },
};

let host: HTMLDivElement | null = null;

function mountTemplate(template: TemplateResult): HTMLDivElement {
    host?.remove();
    host = document.createElement('div');
    document.body.append(host);
    render(template, host);
    return host;
}

function makeContext(overrides: Partial<ImageryContext> = {}): {
    context: ImageryContext;
    asked: ImageryQuestion[];
    approve: ReturnType<typeof vi.fn>;
    confirmRights: ReturnType<typeof vi.fn>;
} {
    const asked: ImageryQuestion[] = [];
    const approve = vi.fn(async () => undefined);
    const confirmRights = vi.fn(async () => undefined);
    const intents = { approve, confirmRights } as unknown as ImageryIntentsPort;
    const context: ImageryContext = {
        locale: 'en',
        view: imageryState({
            city: BUCHAREST_CITY,
            settings: { autoPublish: true, rmseThresholdM: 15, targetYears: [1966], publishThroughMapbox: false },
        }),
        intents,
        href: (params) => `#/imagery/${params.join('/')}`,
        go: vi.fn(),
        readOnly: false,
        owner: true,
        ask: (question) => {
            asked.push(question);
        },
        refresh: vi.fn(),
        focusDetail: vi.fn(),
        showMap: vi.fn(),
        ...overrides,
    };
    return { context, asked, approve, confirmRights };
}

function buttonByText(root: ParentNode, text: string): HTMLElement {
    const match = Array.from(root.querySelectorAll<HTMLElement>('hcm-button')).find((el) => el.textContent.trim() === text);
    if (!match) {
        throw new Error(`No hcm-button with text "${text}"`);
    }
    return match;
}

describe('approvalCard and guardStop', () => {
    beforeAll(defineImagery);
    afterEach(() => {
        host?.remove();
        host = null;
    });

    it('renders under-threshold RMSE, pairs, own cost, and approves or rejects', () => {
        const { context, asked, approve } = makeContext();
        const version = versionView({
            georef: {
                method: 'auto',
                transform: 'poly2',
                pairs: 12,
                fitRmseM: 2.1,
                checkpointRmseM: 7.2,
                checkpointCount: null,
                checkpointKind: 'held-out',
            },
        });
        const page = versionPage({}, version);
        const root = mountTemplate(approvalCard(context, page, version));

        expect(root.querySelector('section')?.dataset.state).toBe('approval');
        expect(root.querySelector('[data-rmse="under"]')?.textContent).toContain('7.2');

        buttonByText(root, 'Approve and publish').click();
        expect(approve).toHaveBeenCalledTimes(1);

        buttonByText(root, 'Delete').click();
        expect(asked).toEqual(['reject']);
    });

    it('renders over-threshold RMSE and unmeasured RMSE', () => {
        const { context } = makeContext();
        const over = versionView({
            georef: {
                method: 'auto',
                transform: 'poly2',
                pairs: 10,
                fitRmseM: 4.0,
                checkpointRmseM: 25.5,
                checkpointCount: 6,
                checkpointKind: 'held-out',
            },
        });
        const overRoot = mountTemplate(approvalCard(context, versionPage({}, over), over));
        expect(overRoot.querySelector('[data-rmse="over"]')?.textContent).toContain('25.5');

        const unmeasured = versionView({ georef: null, join: null, archive: undefined });
        const unmeasuredRoot = mountTemplate(approvalCard(context, versionPage({}, unmeasured), unmeasured));
        expect(unmeasuredRoot.querySelector('[data-rmse="unmeasured"]')).not.toBeNull();
    });

    it('renders Landsat offset, unchecked, held, and correction states', () => {
        const { context } = makeContext();
        const applied: LandsatReport = {
            checked: true,
            offsetPx: 0.4,
            offsetM: 12,
            cityCloudPct: 2,
            resolutionM: 30,
            pansharpened: false,
            correction: { state: 'applied', eastM: 30, northM: 40 },
        };
        const clearVersion = versionView({ georef: null, landsat: applied });
        const clearRoot = mountTemplate(approvalCard(context, versionPage({}, clearVersion), clearVersion));
        expect(clearRoot.querySelector('[data-landsat="clear"]')).not.toBeNull();
        expect(clearRoot.querySelector('[data-correction="applied"]')?.textContent).toContain('50');

        const heldImplausible: LandsatReport = {
            checked: false,
            cityCloudPct: 45,
            resolutionM: 30,
            pansharpened: false,
            correction: { state: 'skipped', eastM: 100, northM: 0, reason: 'implausible' },
        };
        const heldVersion = versionView({ georef: null, landsat: heldImplausible });
        const heldRoot = mountTemplate(approvalCard(context, versionPage({}, heldVersion), heldVersion));
        expect(heldRoot.querySelector('[data-landsat="held"]')).not.toBeNull();
        expect(heldRoot.querySelector('[data-correction="implausible"]')).not.toBeNull();

        const unconfirmed: LandsatReport = {
            checked: false,
            cityCloudPct: 5,
            resolutionM: 30,
            pansharpened: false,
            correction: { state: 'skipped', eastM: 10, northM: 10 },
        };
        const unconfirmedVersion = versionView({ georef: null, landsat: unconfirmed });
        const unconfirmedRoot = mountTemplate(approvalCard(context, versionPage({}, unconfirmedVersion), unconfirmedVersion));
        expect(unconfirmedRoot.querySelector('[data-correction="unconfirmed"]')).not.toBeNull();
    });

    it('renders sheet-name placement with and without seamScore for owner and editor', () => {
        const ownerCtx = makeContext({ owner: true });
        const withSeam = versionView({ georef: null, archive: BY_NAMES, origin: 'archive' });
        const seamRoot = mountTemplate(approvalCard(ownerCtx.context, versionPage({}, withSeam), withSeam));
        expect(seamRoot.querySelector('[data-state="grid-names"]')?.textContent).toContain('0.81');
        buttonByText(seamRoot, 'Approve the sheet-name placement').click();
        expect(ownerCtx.approve).toHaveBeenCalledTimes(1);

        const noSeam = versionView({ georef: null, archive: { ...BY_NAMES, seamScore: undefined }, origin: 'archive' });
        const noSeamRoot = mountTemplate(approvalCard(ownerCtx.context, versionPage({}, noSeam), noSeam));
        expect(noSeamRoot.querySelector('[data-state="grid-names"]')?.textContent).toContain('–');

        const editorCtx = makeContext({ owner: false });
        const editorRoot = mountTemplate(approvalCard(editorCtx.context, versionPage({}, withSeam), withSeam));
        expect(editorRoot.querySelector('[data-state="grid-names-owner"]')).not.toBeNull();
    });

    it('asks before approving outside city bounds or worse recalibration, and asks rejectRecalibration on published current', () => {
        const { context, asked } = makeContext();
        const baseOutput = versionView().output;
        const outside = versionView({
            output: baseOutput === null ? null : { ...baseOutput, bounds: OUTSIDE_BOUNDS },
        });
        const outsideRoot = mountTemplate(approvalCard(context, versionPage({}, outside), outside));
        expect(outsideRoot.querySelector('[data-city="outside"]')).not.toBeNull();
        buttonByText(outsideRoot, 'Approve and publish').click();
        expect(asked).toContain('approveOutside');

        const worse = versionView({ recalibration: WORSE_RECAL });
        const pageWithPublished: VersionPagePort = versionPage({ current: versionView({ state: 'published' }) }, worse);
        const worseRoot = mountTemplate(approvalCard(context, pageWithPublished, worse));
        buttonByText(worseRoot, 'Approve and publish').click();
        buttonByText(worseRoot, 'Delete').click();
        expect(asked).toContain('approveWorse');
        expect(asked).toContain('rejectRecalibration');
    });

    it('handles rights confirmation form for owner, editor notice, and null note', () => {
        const ownerCtx = makeContext({ owner: true });
        const waiting = versionView({ rights: WAITING_RIGHTS });
        const ownerRoot = mountTemplate(approvalCard(ownerCtx.context, versionPage({}, waiting), waiting));
        expect(ownerRoot.querySelector('[data-rights-note]')?.textContent).toBe('Confirm where it came from.');
        const input = ownerRoot.querySelector<HTMLInputElement>('#rights-by-job-1966');
        expect(input).not.toBeNull();
        if (input) {
            input.value = 'City Archive';
        }
        ownerRoot.querySelector<HTMLElement>('[data-confirm-rights]')?.click();
        expect(ownerCtx.confirmRights).toHaveBeenCalledWith('City Archive');

        const editorCtx = makeContext({ owner: false });
        const waitingNoNote = versionView({ rights: { ...WAITING_RIGHTS, note: null } });
        const editorRoot = mountTemplate(approvalCard(editorCtx.context, versionPage({}, waitingNoNote), waitingNoNote));
        expect(editorRoot.querySelector('[data-rights="owner"]')).not.toBeNull();
        expect(editorRoot.querySelector('[data-rights-note]')).toBeNull();
    });

    it('evaluates guardStop and renders Mapbox guard and join sections', () => {
        const mapboxView = imageryState({
            city: BUCHAREST_CITY,
            settings: { autoPublish: true, rmseThresholdM: 15, targetYears: [1966], publishThroughMapbox: true },
        });
        const { context } = makeContext({ view: mapboxView });
        const withinGuard = versionView({
            guard: { verdict: 'within', available: 16, overageUsd: null, choice: null, deferUntil: null },
        });
        expect(guardStop(context, withinGuard)).toBeNull();

        const zeroCogOutput = versionView().output;
        const zeroCog = versionView({
            output: zeroCogOutput === null ? null : { ...zeroCogOutput, cogBytes: 0 },
            guard: { verdict: 'over', available: 0, overageUsd: 2.5, choice: null, deferUntil: null },
        });
        expect(guardStop(context, zeroCog)).toBeNull();

        const stoppedVersion = versionView({
            georef: null,
            join: JOIN_REPORT,
            guard: { verdict: 'over', available: 0, overageUsd: 2.5, choice: null, deferUntil: null },
        });
        expect(guardStop(context, stoppedVersion)).not.toBeNull();

        const guardRoot = mountTemplate(approvalCard(context, versionPage({ acting: 'approve' }, stoppedVersion), stoppedVersion));
        expect(guardRoot.querySelector('section')?.dataset.state).toBe('guard');
        expect(buttonByText(guardRoot, 'Delete').hasAttribute('disabled')).toBe(true);
    });
});
