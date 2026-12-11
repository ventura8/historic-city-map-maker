/**
 * `<hcm-home-page>` dashboard tests: counts (holdings, waiting, what needs you), refresh, service health chips and
 * error retry, public map status and skipped documents across every entity editor, and empty/loading states.
 */
import { axeViolations } from '@hcm/test-support/axe';
import { html } from 'lit';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { defineHcmHomePage, publicMapText } from '../../../src/admin/home/hcm-home-page.js';
import type { HomeIntentsPort, HomeViewState, PublicMapPort } from '../../../src/admin/home/home-port.js';
import { FakeArea } from '../editing/fake-area.js';
import { homeState, page } from '../ops/fixtures.js';
import { cleanup, deep, deepAll, deepText, defineAll, mount } from '../shell/fake-app.js';

const ZERO_NEEDS = {
    versionsToApprove: 0,
    roleRequests: 0,
    suggestionsToReview: 0,
    photosToReview: 0,
    placesToReview: 0,
    storiesToReview: 0,
    failedJobs: 0,
} as const;

describe('<hcm-home-page>', () => {
    beforeAll(defineAll);
    afterEach(cleanup);

    it('happyPath_rendersCountsHealthPublicMapSkippedDocumentsAndRefreshes', async () => {
        const base = homeState();
        const home = new FakeArea<HomeViewState, HomeIntentsPort>(
            homeState({
                publicMap: {
                    ...base.publicMap,
                    doc: {
                        id: 'bucharest',
                        path: 'manifests/bucharest',
                        version: '',
                        pending: false,
                        data: {
                            status: 'idle',
                            builtAt: '2026-10-17T09:00:00.000Z',
                            skipped: [
                                { entity: 'photo', id: 'p1', code: 'validation.required', path: 'title.ro' },
                                { entity: 'poi', id: 'gara', code: 'validation.required', path: 'links[0].url' },
                                { entity: 'layer', id: 'corona-1968', code: 'validation.required', path: 'attribution' },
                                { entity: 'poiCategory', id: 'piete', code: 'validation.value', path: '' },
                                { entity: 'story', id: 'teatrul', code: 'validation.required', path: 'body' },
                            ],
                            error: null,
                        },
                    },
                },
            }),
            { refresh: Promise.resolve() },
        );
        const { element } = await page('home', home);

        expect(deepAll(element, 'a.tile[data-attention]').length).toBeGreaterThan(0);
        expect(deepAll(element, 'ul.chips li.tag')).toHaveLength(6);
        expect(deepAll(element, 'ul.skipped a').map((link) => link.getAttribute('href'))).toEqual([
            '#/photos/p1',
            '#/pois/gara',
            '#/layers/corona-1968',
            '#/settings/categories/piete',
            '#/stories/teatrul',
        ]);

        deep(element, '.actions hcm-button').click();
        expect(home.named('refresh')).toEqual(['refresh']);
        expect(await axeViolations(element)).toEqual([]);
    });

    it('happyPath_allZeroNeedsShowsNothingToDoAndEmptySkippedList', async () => {
        const base = homeState();
        const home = new FakeArea<HomeViewState, HomeIntentsPort>(
            homeState({
                counts: { ...(base.counts as NonNullable<HomeViewState['counts']>), ...ZERO_NEEDS },
                publicMap: {
                    status: 'ready',
                    reconnecting: false,
                    failure: null,
                    doc: null,
                },
            }),
        );
        const { element } = await page('home', home);

        const needsSection = deep(element, 'section[aria-labelledby="adminShell.home.needsYou"]');
        expect(needsSection.querySelector('ul.tiles')).toBeNull();
        expect(deepAll(element, 'ul.skipped')).toEqual([]);
        expect(deepText(element)).toContain(publicMapText('en', null));
    });

    it('badPath_loadingCountsNullCountsAndHealthErrorOfferRetry', async () => {
        const home = new FakeArea<HomeViewState, HomeIntentsPort>(
            homeState({
                countsStatus: 'loading',
                counts: null,
                health: { status: 'error', chips: [], reconnecting: true },
                publicMap: { status: 'loading', reconnecting: true, failure: null, doc: null },
            }),
        );
        const { element } = await page('home', home);

        expect(deep(element, '.actions hcm-button').hasAttribute('disabled')).toBe(true);
        expect(deepText(element)).toContain('…');
        expect(deepText(element)).toContain(publicMapText('en', undefined));

        deep(element, 'section[aria-labelledby="services"] hcm-button').click();
        expect(home.named('retry')).toEqual(['retry']);
    });

    it('badPath_rendersEmptyWithoutViewAndHandlesPublicMapStates', async () => {
        defineHcmHomePage();
        const standalone = await mount(html`<hcm-home-page></hcm-home-page>`);
        expect(deepText(standalone)).toBe('');

        const failed: PublicMapPort = {
            status: 'failed',
            builtAt: null,
            skipped: [],
            error: { key: 'apiError.internal' },
        };
        const building: PublicMapPort = {
            status: 'building',
            builtAt: '2026-10-17T09:00:00.000Z',
            skipped: [],
            error: null,
        };
        expect(publicMapText('en', failed).length).toBeGreaterThan(0);
        expect(publicMapText('en', building).length).toBeGreaterThan(0);
    });
});
