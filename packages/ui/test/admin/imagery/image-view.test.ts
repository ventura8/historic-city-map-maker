/**
 * Unit tests for `imageView` and `ownCost` (`packages/ui/src/admin/imagery/image-view.ts`): coverage text, small/loading/failed/ready
 * image states, retry and actual-pixels controls, and own-tiles storage cost wording.
 */
import type { LayerVersionState, UiLocale } from '@hcm/shared';
import { render } from 'lit';
import { describe, expect, it, vi } from 'vitest';

import type { ImageryContext } from '../../../src/admin/imagery/context.js';
import { imageView, ownCost } from '../../../src/admin/imagery/image-view.js';
import type { ImageryIntentsPort, ImageryViewState, VersionViewPort } from '../../../src/admin/imagery/imagery-port.js';
import { FakeArea } from '../editing/fake-area.js';
import { imageryState, versionView } from './fixtures.js';

type Output = NonNullable<VersionViewPort['output']>;

function baseOutput(overrides: Partial<Output> = {}): Output {
    const output = versionView().output;
    if (output === null) {
        throw new Error('fixture versionView must include output');
    }
    return { ...output, ...overrides };
}

interface BuiltContext {
    readonly context: ImageryContext;
    readonly area: FakeArea<ImageryViewState, ImageryIntentsPort>;
    readonly showMap: ReturnType<typeof vi.fn>;
}

function makeContext(viewOverrides: Partial<ImageryViewState> = {}, overrides: Partial<ImageryContext> = {}): BuiltContext {
    const view = imageryState(viewOverrides);
    const area = new FakeArea<ImageryViewState, ImageryIntentsPort>(view);
    const showMap = vi.fn();
    const context: ImageryContext = {
        locale: 'en',
        view,
        intents: area.intents,
        href: (params) => `#/imagery/${params.join('/')}`,
        go: vi.fn(),
        readOnly: false,
        ask: vi.fn(),
        refresh: vi.fn(),
        focusDetail: vi.fn(),
        showMap,
        ...overrides,
    };
    return { context, area, showMap };
}

function renderImageView(
    context: ImageryContext,
    output: Output = baseOutput(),
    state: LayerVersionState = 'awaiting_approval',
): HTMLElement {
    const host = document.createElement('div');
    render(imageView(context, output, state), host);
    return host;
}

function renderOwnCost(version: VersionViewPort, locale: UiLocale = 'en'): HTMLElement {
    const host = document.createElement('div');
    render(ownCost(locale, version), host);
    return host;
}

describe('imageView', () => {
    it('happyPath_rendersCoverageWhenMeasuredAndOmitsWhenNull', () => {
        const { context } = makeContext({ image: { status: 'none' } });

        const withPct = renderImageView(context, baseOutput({ coveragePct: 84.5 }));
        expect(withPct.querySelector('[data-coverage]')?.textContent).toContain('84.5');

        const withoutPct = renderImageView(context, baseOutput({ coveragePct: null }));
        expect(withoutPct.querySelector('[data-coverage]')).toBeNull();
    });

    it('happyPath_rendersSmallStateMessageForRejectedEndedMapboxAndWaitingVersions', () => {
        const ownTiles = { autoPublish: true, rmseThresholdM: 15, targetYears: [1966], publishThroughMapbox: false };
        const mapboxTiles = { ...ownTiles, publishThroughMapbox: true };

        const rejected = renderImageView(makeContext({ image: { status: 'small' }, settings: ownTiles }).context, baseOutput(), 'rejected');
        const ended = renderImageView(makeContext({ image: { status: 'small' }, settings: ownTiles }).context, baseOutput(), 'published');
        const mapbox = renderImageView(
            makeContext({ image: { status: 'small' }, settings: mapboxTiles }).context,
            baseOutput(),
            'awaiting_approval',
        );
        const waiting = renderImageView(
            makeContext({ image: { status: 'small' }, settings: ownTiles }).context,
            baseOutput(),
            'awaiting_approval',
        );

        const rejectedText = rejected.querySelector('[data-image="small"]')?.textContent ?? '';
        const endedText = ended.querySelector('[data-image="small"]')?.textContent ?? '';
        const mapboxText = mapbox.querySelector('[data-image="small"]')?.textContent ?? '';
        const waitingText = waiting.querySelector('[data-image="small"]')?.textContent ?? '';

        expect(rejectedText.length).toBeGreaterThan(0);
        expect(endedText).toBe(mapboxText);
        expect(waitingText).not.toBe(endedText);
        expect(rejectedText).not.toBe(endedText);
    });

    it('happyPath_rendersLoadingState', () => {
        const { context } = makeContext({ image: { status: 'loading' } });
        const host = renderImageView(context);
        const note = host.querySelector('[data-image="loading"]');
        expect(note?.getAttribute('role')).toBe('status');
        expect((note?.textContent ?? '').length).toBeGreaterThan(0);
    });

    it('badPath_rendersFailedStateWithRetryForTransientErrorAndWithoutRetryForGoneTiles', () => {
        const retryable = makeContext({
            image: { status: 'failed', notice: { key: 'apiError.imagery.tilesUnreachable' } },
        });
        const host = renderImageView(retryable.context);
        expect(host.querySelector('[data-image="failed"]')?.getAttribute('role')).toBe('alert');
        const retryButton = host.querySelector<HTMLElement>('hcm-button[icon="replay"]');
        expect(retryButton).not.toBeNull();
        retryButton?.click();
        expect(retryable.area.calls.map((call) => call.method)).toEqual(['retryImage']);

        const noIntents = makeContext(
            { image: { status: 'failed', notice: { key: 'apiError.imagery.tilesUnreachable' } } },
            { intents: null },
        );
        renderImageView(noIntents.context).querySelector<HTMLElement>('hcm-button[icon="replay"]')?.click();

        const gone = makeContext({
            image: { status: 'failed', notice: { key: 'apiError.imagery.tilesGone' } },
        });
        const goneHost = renderImageView(gone.context);
        expect(goneHost.querySelector('[data-image="failed"]')).not.toBeNull();
        expect(goneHost.querySelector('hcm-button[icon="replay"]')).toBeNull();
    });

    it('happyPath_rendersControlsAndTriggersShowMapAndActualPixelsWhenReady', () => {
        const ready = makeContext({ image: { status: 'ready' } });
        const host = renderImageView(ready.context);
        expect(host.querySelector('[data-image]')).toBeNull();

        const seeImage = host.querySelector<HTMLElement>('hcm-button[icon="map"]');
        const actualPixels = host.querySelector<HTMLElement>('hcm-button[icon="zoom_in"]');
        expect(seeImage).not.toBeNull();
        expect(actualPixels).not.toBeNull();

        seeImage?.click();
        expect(ready.showMap).toHaveBeenCalledTimes(1);

        actualPixels?.click();
        expect(ready.showMap).toHaveBeenCalledTimes(2);
        expect(ready.area.calls.map((call) => call.method)).toEqual(['actualPixels']);

        const noIntents = makeContext({ image: { status: 'ready' } }, { intents: null });
        renderImageView(noIntents.context).querySelector<HTMLElement>('hcm-button[icon="zoom_in"]')?.click();
        expect(noIntents.showMap).toHaveBeenCalledTimes(1);

        const notReady = makeContext({ image: { status: 'none' } });
        expect(renderImageView(notReady.context).querySelector('hcm-button[icon="zoom_in"]')).toBeNull();
    });
});

describe('ownCost', () => {
    it('happyPath_rendersOwnTilesCostSummaryAndFloorsSmallSizesAtOneMb', () => {
        const version = versionView({
            output: baseOutput({ tiles: { path: 'tiles/v1', bytes: 50_000_000 } }),
        });
        const host = renderOwnCost(version, 'en');
        const text = host.querySelector('[data-own-cost]')?.textContent ?? '';
        expect(text).toContain('50');
        expect(text).toContain('0.1');

        const tiny = versionView({
            output: baseOutput({ tiles: { path: 'tiles/tiny', bytes: 100_000 } }),
        });
        const tinyText = renderOwnCost(tiny, 'ro').querySelector('[data-own-cost]')?.textContent ?? '';
        expect(tinyText).toContain('1');
    });

    it('badPath_rendersNothingWhenOutputOrTilesAreAbsent', () => {
        expect(renderOwnCost(versionView({ output: null })).querySelector('[data-own-cost]')).toBeNull();
        expect(renderOwnCost(versionView({ output: baseOutput({ tiles: null }) })).querySelector('[data-own-cost]')).toBeNull();
    });
});
