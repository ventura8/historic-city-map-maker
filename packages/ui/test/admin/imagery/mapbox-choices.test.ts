/**
 * Unit tests for `packages/ui/src/admin/imagery/mapbox-choices.ts`: Mapbox compute-unit cost line and guard choices.
 */
import { render } from 'lit';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { ImageryContext } from '../../../src/admin/imagery/context.js';
import type { ImageryIntentsPort, VersionPagePort, VersionViewPort } from '../../../src/admin/imagery/imagery-port.js';
import { costText, guarded, type Guard } from '../../../src/admin/imagery/mapbox-choices.js';
import { cleanup, deep, deepAll, defineAll } from '../shell/fake-app.js';
import { imageryState, versionPage, versionView } from './fixtures.js';

interface TestContext {
    readonly context: ImageryContext;
    readonly ask: ReturnType<typeof vi.fn>;
    readonly choose: ReturnType<typeof vi.fn>;
    readonly download: ReturnType<typeof vi.fn>;
    readonly studioDone: ReturnType<typeof vi.fn>;
}

function makeContext(readOnly = false): TestContext {
    const ask = vi.fn();
    const choose = vi.fn(() => Promise.resolve());
    const download = vi.fn(() => Promise.resolve());
    const studioDone = vi.fn(() => Promise.resolve());
    const intents = { choose, download, studioDone } as unknown as ImageryIntentsPort;
    const context: ImageryContext = {
        locale: 'en',
        view: imageryState(),
        intents,
        href: (params) => ['#/imagery', ...params].join('/'),
        go: () => undefined,
        readOnly,
        ask,
        refresh: () => undefined,
        focusDetail: () => undefined,
        showMap: () => undefined,
    };
    return { context, ask, choose, download, studioDone };
}

function mountTemplate(template: ReturnType<typeof costText>): HTMLElement {
    const root = document.createElement('div');
    document.body.append(root);
    render(template, root);
    return root;
}

function makeGuard(overrides: Partial<Guard> = {}): Guard {
    return {
        verdict: 'over',
        available: 5,
        overageUsd: 1.25,
        choice: null,
        deferUntil: null,
        ...overrides,
    };
}

afterEach(() => {
    cleanup();
    document.body.replaceChildren();
});

describe('costText', () => {
    beforeAll(defineAll);

    it('happyPath_rendersEstimateAndAvailableComputeUnits', () => {
        const { context } = makeContext();
        const root = mountTemplate(costText(context, versionPage(), versionView({ estimate: 3.5 })));

        const text = deep(root, '[data-estimate]').textContent;
        expect(text).toContain('3.5');
        expect(text).toContain('16');
    });

    it('badPath_handlesMissingUsageAndNullEstimate', () => {
        const { context } = makeContext();
        const page: VersionPagePort = versionPage({ usage: null });
        const version: VersionViewPort = versionView({ estimate: null });
        const root = mountTemplate(costText(context, page, version));

        expect(deep(root, '[data-estimate]').textContent).toContain('0');
    });
});

describe('guarded', () => {
    beforeAll(defineAll);

    it('happyPath_studioChoiceRendersStepsAndDispatchesDownloadAndDone', () => {
        const { context, download, studioDone } = makeContext();
        const page = versionPage({ downloaded: true });
        const root = mountTemplate(guarded(context, page, makeGuard({ choice: 'studio' }), versionView()));

        expect(deep(root, '[data-state="studio-steps"]')).toBeTruthy();
        expect(deep(root, 'a.external').getAttribute('href')).toBe('https://studio.mapbox.com/tilesets/');
        expect(deepAll(root, 'hcm-icon[name="check_circle"]')).toHaveLength(1);

        const buttons = deepAll(root, 'hcm-button');
        buttons[0]?.click();
        buttons[1]?.click();
        expect(download).toHaveBeenCalledTimes(1);
        expect(studioDone).toHaveBeenCalledTimes(1);
    });

    it('happyPath_deferChoiceWithDateRendersDeferredNote', () => {
        const { context } = makeContext();
        const guard = makeGuard({ choice: 'defer', deferUntil: '2026-12-01T00:00:00.000Z' });
        const root = mountTemplate(guarded(context, versionPage(), guard, versionView()));

        expect(deep(root, '[data-state="deferred"]').textContent).toContain('2026');
    });

    it('happyPath_overVerdictOffersStudioDeferAndPay', () => {
        const { context, ask, choose } = makeContext();
        const guard = makeGuard({ verdict: 'over', overageUsd: 2.5 });
        const root = mountTemplate(guarded(context, versionPage(), guard, versionView()));

        expect(deep(root, '.choices').getAttribute('data-state')).toBe('over-budget');
        expect(deepAll(root, 'a[href="#/layers"]')).toHaveLength(0);

        const buttons = deepAll(root, 'hcm-button');
        expect(buttons).toHaveLength(3);
        buttons[0]?.click();
        buttons[1]?.click();
        buttons[2]?.click();
        expect(choose).toHaveBeenNthCalledWith(1, 'studio');
        expect(choose).toHaveBeenNthCalledWith(2, 'defer');
        expect(ask).toHaveBeenCalledWith('pay');
    });

    it('happyPath_cityOverOffersStudioAndDeferWithoutPay', () => {
        const { context } = makeContext();
        const guard = makeGuard({ verdict: 'city-over', available: -2, overageUsd: null });
        const root = mountTemplate(guarded(context, versionPage(), guard, versionView({ estimate: null })));

        expect(deep(root, '.choices').getAttribute('data-state')).toBe('city-over');
        expect(deepAll(root, 'hcm-button')).toHaveLength(2);
    });

    it('badPath_tilesetLimitShowsLayersLinkAndOnlyStudioButton', () => {
        const { context } = makeContext();
        const guard = makeGuard({ verdict: 'tileset-limit', choice: 'defer', deferUntil: null });
        const root = mountTemplate(guarded(context, versionPage(), guard, versionView()));

        expect(deep(root, '.choices').getAttribute('data-state')).toBe('tileset-limit');
        expect(deep(root, 'a[href="#/layers"]')).toBeTruthy();
        expect(deepAll(root, 'hcm-button')).toHaveLength(1);
    });

    it('badPath_tooLargeShowsMegabytesAndDisablesButtonsWhenBusyOrReadOnly', () => {
        const { context } = makeContext(true);
        const guard = makeGuard({ verdict: 'too-large' });
        const version = versionView({ output: null });
        const root = mountTemplate(guarded(context, versionPage({ acting: 'approve' }), guard, version));

        expect(deep(root, '.choices').getAttribute('data-state')).toBe('too-large');
        expect(deep(root, '[role="alert"]').textContent).toContain('0');
        expect(deep(root, 'hcm-button').hasAttribute('disabled')).toBe(true);
    });
});
