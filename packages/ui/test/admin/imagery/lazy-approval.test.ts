/**
 * Unit tests for `packages/ui/src/admin/imagery/lazy-approval.ts`: loading the Mapbox choices chunk and rendering through it.
 */
import { html, render } from 'lit';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import type { ImageryContext } from '../../../src/admin/imagery/context.js';
import { lazyMapboxChoices, MAPBOX_CHOICES_CHUNK } from '../../../src/admin/imagery/lazy-approval.js';
import { cleanup, deep, defineAll } from '../shell/fake-app.js';
import { imageryState, versionPage, versionView } from './fixtures.js';

function contextOf(refresh: () => void): ImageryContext {
    return {
        locale: 'en',
        view: imageryState(),
        intents: null,
        href: (params) => ['#/imagery', ...params].join('/'),
        go: () => undefined,
        readOnly: false,
        ask: () => undefined,
        refresh,
        focusDetail: () => undefined,
        showMap: () => undefined,
    };
}

afterEach(() => {
    cleanup();
    document.body.replaceChildren();
});

describe('lazyMapboxChoices', () => {
    beforeAll(defineAll);

    it('happyPath_loadsChunkAndRendersMapboxCostText', async () => {
        const root = document.createElement('div');
        document.body.append(root);
        const page = versionPage();
        const version = versionView();
        const draw = (): void => {
            render(
                lazyMapboxChoices(context, (chunk) => html`${chunk.costText(context, page, version)}`),
                root,
            );
        };
        const context = contextOf(draw);
        draw();

        await MAPBOX_CHOICES_CHUNK.load();
        draw();

        expect(deep(root, '[data-estimate]').textContent).toContain('2.5');
    });
});
