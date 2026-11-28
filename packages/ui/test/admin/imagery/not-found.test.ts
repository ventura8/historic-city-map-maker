/**
 * Unit tests for `packages/ui/src/admin/imagery/not-found.ts`: missing scene/version pane and link back to the list.
 */
import { render } from 'lit';
import { afterEach, describe, expect, it } from 'vitest';

import type { ImageryContext } from '../../../src/admin/imagery/context.js';
import { notFoundPane } from '../../../src/admin/imagery/not-found.js';
import { deep } from '../shell/fake-app.js';
import { imageryState } from './fixtures.js';

function contextOf(locale: 'en' | 'ro'): ImageryContext {
    return {
        locale,
        view: imageryState(),
        intents: null,
        href: (params) => ['#/imagery', ...params].join('/'),
        go: () => undefined,
        readOnly: false,
        ask: () => undefined,
        refresh: () => undefined,
        focusDetail: () => undefined,
        showMap: () => undefined,
    };
}

afterEach(() => {
    document.body.replaceChildren();
});

describe('notFoundPane', () => {
    it('happyPath_rendersLocalizedHeadingAndBackToListLink', () => {
        const root = document.createElement('div');
        document.body.append(root);
        render(notFoundPane(contextOf('en'), 'adminContent.imagery.sceneNotFound'), root);

        const heading = deep(root, 'h2[data-detail-heading]');
        const link = deep(root, 'a');
        expect(heading.getAttribute('tabindex')).toBe('-1');
        expect(heading.textContent.trim().length).toBeGreaterThan(0);
        expect(link.getAttribute('href')).toBe('#/imagery');
        expect(link.textContent.trim().length).toBeGreaterThan(0);
    });
});
