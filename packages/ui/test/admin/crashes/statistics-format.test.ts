import { afterEach, describe, expect, it } from 'vitest';

import {
    dailyLine,
    deviceName,
    errorName,
    eventName,
    formatCount,
    formatDuration,
    surfaceName,
} from '../../../src/admin/crashes/statistics-format.js';
import { contentText } from '../../../src/admin/shell/text.js';
import { cleanup, fixture } from '../../helpers.js';

afterEach(cleanup);

describe('statistics-format', () => {
    it('happyPath_formatsCountsAndDurations', () => {
        expect(formatCount('en', 1234.6)).toBe('1,235');
        expect(formatCount('en', 0)).toBe('0');
        expect(formatDuration('en', null)).toBe('—');
        expect(formatDuration('en', 45_000)).toBe(contentText('en', 'adminContent.statistics.numbers.seconds', { count: '45' }));
        expect(formatDuration('en', 150_000)).toBe(contentText('en', 'adminContent.statistics.numbers.minutes', { count: '2.5' }));
    });

    it('happyPath_translatesKnownSurfacesDevicesAndEvents', () => {
        expect(surfaceName('en', 'viewer')).toBe(contentText('en', 'adminContent.statistics.numbers.surface.viewer'));
        expect(surfaceName('en', '(not set)')).toBe(contentText('en', 'adminContent.statistics.numbers.surface.notSet'));
        expect(deviceName('en', 'desktop')).toBe(contentText('en', 'adminContent.statistics.numbers.device.desktop'));
        expect(deviceName('en', 'smarttv')).toBe('smarttv');
        expect(eventName('en', 'share')).toBe(contentText('en', 'adminContent.statistics.numbers.event.share'));
        expect(eventName('en', 'custom_event')).toBe('custom_event');
    });

    it('happyPath_formatsKnownErrorCodesAndLeavesUnknownCodesAsIs', () => {
        expect(errorName('en', 'unknown_code')).toBe('unknown_code');
        const apiError = errorName('en', 'apiError.conflict');
        expect(apiError).toContain('(apiError.conflict)');
        expect(apiError).not.toBe('apiError.conflict');
        const withPlaceholder = errorName('en', 'adminContent.statistics.numbers.seconds');
        expect(withPlaceholder).toContain('…');
        expect(withPlaceholder).toContain('(adminContent.statistics.numbers.seconds)');
    });

    it('happyPath_rendersDailyLineSvgForMultipleAndSingleDays', async () => {
        const multi = await fixture<SVGSVGElement>(
            dailyLine('Viewer daily', [
                { date: '2026-11-01', visitors: 0, sessions: 0 },
                { date: '2026-11-02', visitors: 10, sessions: 12 },
                { date: '2026-11-03', visitors: 5, sessions: 6 },
            ]),
        );
        expect(multi.getAttribute('role')).toBe('img');
        expect(multi.getAttribute('aria-label')).toBe('Viewer daily');
        expect(multi.querySelector('polyline')?.getAttribute('points')).toBe('0,31 60,1 120,16');

        const single = await fixture<SVGSVGElement>(dailyLine('Single day', [{ date: '2026-11-01', visitors: 0, sessions: 0 }]));
        expect(single.querySelector('polyline')?.getAttribute('points')).toBe('0,31');
    });
});
