/**
 * Unit tests for the Statistics view's formatters (`packages/ui/src/admin/crashes/statistics-format.ts`):
 * counts, durations, GA4 labels, error codes and the inline daily sparkline SVG.
 */
import { render } from 'lit';
import { describe, expect, it } from 'vitest';

import {
    dailyLine,
    deviceName,
    errorName,
    eventName,
    formatCount,
    formatDuration,
    surfaceName,
} from '../../../src/admin/crashes/statistics-format.js';
import { contentText, noticeText } from '../../../src/admin/shell/text.js';

describe('statistics-format', () => {
    it('formats whole and rounded counts for the active locale', () => {
        expect(formatCount('en', 1234.6)).toBe(new Intl.NumberFormat('en').format(1235));
        expect(formatCount('ro', 0)).toBe('0');
    });

    it('formats durations as a dash, seconds under two minutes, or minutes from two minutes up', () => {
        expect(formatDuration('en', null)).toBe('—');
        expect(formatDuration('en', 45_400)).toBe(
            contentText('en', 'adminContent.statistics.numbers.seconds', { count: formatCount('en', 45.4) }),
        );
        expect(formatDuration('en', 150_000)).toBe(
            contentText('en', 'adminContent.statistics.numbers.minutes', {
                count: new Intl.NumberFormat('en', { maximumFractionDigits: 1 }).format(2.5),
            }),
        );
    });

    it('translates known surfaces and maps unknown ones to notSet', () => {
        expect(surfaceName('en', 'viewer')).toBe(contentText('en', 'adminContent.statistics.numbers.surface.viewer'));
        expect(surfaceName('en', '(not set)')).toBe(contentText('en', 'adminContent.statistics.numbers.surface.notSet'));
    });

    it('translates known devices and events and leaves unknown ones as-is', () => {
        expect(deviceName('en', 'desktop')).toBe(contentText('en', 'adminContent.statistics.numbers.device.desktop'));
        expect(deviceName('en', 'smart-tv')).toBe('smart-tv');
        expect(eventName('en', 'year_change')).toBe(contentText('en', 'adminContent.statistics.numbers.event.year_change'));
        expect(eventName('en', 'custom_event')).toBe('custom_event');
    });

    it('formats known API and catalogue error codes, replacing placeholders, and keeps unknown or missing ones', () => {
        expect(errorName('en', 'unknown_code')).toBe('unknown_code');

        const apiWords = noticeText('en', 'apiError.invalidRequest').replace(/\{\w+\}/g, '…');
        expect(errorName('en', 'apiError.invalidRequest')).toBe(`${apiWords} (apiError.invalidRequest)`);

        const catalogueKey = 'adminContent.statistics.numbers.seconds';
        const catalogueWords = noticeText('en', catalogueKey).replace(/\{\w+\}/g, '…');
        expect(errorName('en', catalogueKey)).toBe(`${catalogueWords} (${catalogueKey})`);

        expect(errorName('en', 'adminSetup.missingKeyForTest')).toBe('adminSetup.missingKeyForTest');
    });

    it('renders a daily sparkline SVG for multiple days, a single day and an empty series', () => {
        const host = document.createElement('div');
        render(
            dailyLine('Viewer: peak 10', [
                { date: '2026-11-01', visitors: 0, sessions: 0 },
                { date: '2026-11-02', visitors: 5, sessions: 6 },
                { date: '2026-11-03', visitors: 10, sessions: 12 },
            ]),
            host,
        );
        const svgEl = host.querySelector('svg.daily');
        const polyline = host.querySelector('polyline');
        expect(svgEl?.getAttribute('role')).toBe('img');
        expect(svgEl?.getAttribute('aria-label')).toBe('Viewer: peak 10');
        expect(polyline?.getAttribute('points')).toBe('0,31 60,16 120,1');

        render(dailyLine('Single day', [{ date: '2026-11-01', visitors: 4, sessions: 4 }]), host);
        expect(host.querySelector('polyline')?.getAttribute('points')).toBe('0,1');

        render(dailyLine('No days', []), host);
        expect(host.querySelector('polyline')?.getAttribute('points')).toBe('');
    });
});
