import { render, type TemplateResult } from 'lit';
import { afterEach, describe, expect, it } from 'vitest';

import { barCard, formatShare, pageName, screenName, statCards } from '../../../src/admin/crashes/statistics-bars.js';

function mount(template: TemplateResult): HTMLDivElement {
    const host = document.createElement('div');
    document.body.append(host);
    render(template, host);
    return host;
}

describe('statistics-bars', () => {
    afterEach(() => {
        document.body.replaceChildren();
    });

    it('happyPath_formatsSharesInEnglishAndRomanian', () => {
        expect(formatShare('en', 0.62)).toBe('62%');
        expect(formatShare('en', 0)).toBe('0%');
        expect(formatShare('en', 1)).toBe('100%');
        expect(formatShare('ro', 0.5)).toMatch(/^50\s?%$/);
    });

    it('happyPath_mapsKnownPagePathsAndLeavesUnknownPathsUnchanged', () => {
        expect(pageName('en', '/')).toBe('The public map');
        expect(pageName('en', '/index.html')).toBe('The public map');
        expect(pageName('ro', '/admin/')).toBe('Administrarea');
        expect(pageName('ro', '/admin/index.html')).toBe('Administrarea');
        expect(pageName('en', '/start/')).toBe('/start/');
    });

    it('happyPath_mapsKnownAdminScreensAndLeavesUnknownRoutesUnchanged', () => {
        expect(screenName('en', 'crashes')).toBe('Crashes');
        expect(screenName('en', '(not set)')).toBe('(not set)');
    });

    it('happyPath_rendersStatCardsWithOptionalVisitorsHook', () => {
        const host = mount(
            statCards('Key numbers', [
                { label: 'Visitors', value: '120', hook: 'visitors' },
                { label: 'Visits', value: '200' },
                { label: 'Events', value: '50', hook: 'other' },
            ]),
        );

        const list = host.querySelector('ul.stats');
        expect(list?.getAttribute('aria-label')).toBe('Key numbers');
        const values = [...host.querySelectorAll('.stat-value')];
        expect(values).toHaveLength(3);
        expect(values[0]?.hasAttribute('data-statistics-visitors')).toBe(true);
        expect(values[0]?.textContent).toBe('120');
        expect(values[1]?.hasAttribute('data-statistics-visitors')).toBe(false);
        expect(values[2]?.hasAttribute('data-statistics-visitors')).toBe(false);
    });

    it('happyPath_rendersBarCardWithRawPathsAndShowAllForMoreThanFiveItems', () => {
        const items = [
            { name: '/', count: 100 },
            { name: '/admin/', count: 50 },
            { name: '/custom/', count: 25 },
            { name: '/a/', count: 10 },
            { name: '/b/', count: 5 },
            { name: '/c/', count: 5 },
            { name: '/d/', count: 5 },
        ];
        const host = mount(barCard('en', 'Most viewed pages', items, { name: (value) => pageName('en', value), raw: true }));

        expect(host.querySelector('section.card h4')?.textContent).toBe('Most viewed pages');
        const topRows = [...host.querySelectorAll('section.card > ol.bars > li.bar-row')];
        expect(topRows).toHaveLength(5);
        expect(topRows[0]?.querySelector('code.bar-raw')?.textContent).toBe('/');
        expect(topRows[0]?.querySelector('.bar-value')?.textContent).toBe('100');
        expect(topRows[0]?.querySelector('.bar-share')?.textContent).toBe('50%');
        expect(topRows[0]?.querySelector<HTMLElement>('.bar-fill')?.style.getPropertyValue('--hcm-bar')).toBe('100%');
        expect(topRows[2]?.querySelector('code.bar-raw')).toBeNull();

        const more = host.querySelector('details.more');
        expect(more?.querySelector('summary')?.textContent).toBe('Show all 7');
        expect(more?.querySelector('ol.bars')?.getAttribute('start')).toBe('6');
        expect(more?.querySelectorAll('ol.bars > li.bar-row')).toHaveLength(2);
    });

    it('happyPath_rendersBarCardWithoutRawOrDetailsWhenFiveOrFewerItems', () => {
        const items = [
            { name: 'crashes', count: 30 },
            { name: 'photos', count: 10 },
        ];
        const host = mount(barCard('en', 'Screens', items, { name: (value) => screenName('en', value) }));

        const rows = [...host.querySelectorAll('ol.bars > li.bar-row')];
        expect(rows).toHaveLength(2);
        expect(rows[0]?.querySelector('code.bar-raw')).toBeNull();
        expect(rows[1]?.querySelector('.bar-share')?.textContent).toBe('25%');
        expect(host.querySelector('details.more')).toBeNull();
    });

    it('badPath_rendersEmptyStateAndHandlesZeroCountItems', () => {
        const emptyHost = mount(barCard('en', 'Empty list', [], { name: (value) => value }));
        expect(emptyHost.querySelector('ol.bars')).toBeNull();
        expect(emptyHost.querySelector('p.note')?.textContent).toBeTruthy();

        const zeroHost = mount(barCard('en', 'Zeroes', [{ name: 'share', count: 0 }], { name: (value) => value, raw: false }));
        expect(zeroHost.querySelector<HTMLElement>('.bar-fill')?.style.getPropertyValue('--hcm-bar')).toBe('0%');
        expect(zeroHost.querySelector('.bar-share')?.textContent).toBe('0%');
        expect(zeroHost.querySelector('code.bar-raw')).toBeNull();
    });
});
