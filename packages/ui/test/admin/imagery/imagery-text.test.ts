import { describe, expect, it } from 'vitest';

import {
    datasetText,
    dayText,
    labelText,
    numberText,
    pluralOf,
    reasonText,
    versionDetail,
    versionStateText,
    waitText,
    wordedWait,
} from '../../../src/admin/imagery/imagery-text.js';
import { versionItem } from './fixtures.js';

describe('the Imagery words', () => {
    it('happyPath_aWaitWithoutADateALabelWithoutEnglishAndAJobWithoutProgress', () => {
        const job = { id: 'job-1966', status: 'running', progress: null, step: null, waitReason: null, retryAt: null, attempt: 1 } as const;

        expect(waitText('en', 'deferred', null)).not.toContain('{date}');
        expect(waitText('en', 'deferred', '2026-11-28T00:00:00Z')).toContain(dayText('en', '2026-11-28T00:00:00Z'));
        expect(labelText({ ro: 'Planul 1911' }, 'en')).toBe('Planul 1911');
        expect(labelText({ ro: 'Planul 1911', en: 'The 1911 plan' }, 'en')).toBe('The 1911 plan');
        expect(labelText({ ro: 'Planul 1911', en: 'The 1911 plan' }, 'ro')).toBe('Planul 1911');
        expect(versionDetail('en', versionItem({ state: 'processing' }), job)).toBe('Processing');
        expect(versionDetail('en', versionItem({ state: 'published' }), undefined)).toBe(versionStateText('en', 'published'));
    });

    it('happyPath_aJobWithProgressOrWaitAndADatasetAndNumbersAreWorded', () => {
        const waiting = {
            id: 'job-1966',
            status: 'queued',
            progress: null,
            step: null,
            waitReason: 'gcps',
            retryAt: null,
            attempt: 1,
        } as const;
        const running = {
            id: 'job-1966',
            status: 'running',
            progress: 0.42,
            step: 'warp',
            waitReason: null,
            retryAt: null,
            attempt: 1,
        } as const;

        expect(wordedWait(null)).toBeNull();
        expect(wordedWait('worker')).toBeNull();
        expect(wordedWait('free-tier')).toBeNull();
        expect(wordedWait('gcps')).toBe('gcps');
        expect(versionDetail('en', versionItem({ state: 'needs_gcps' }), waiting)).toContain('·');
        expect(versionDetail('en', versionItem({ state: 'processing' }), running)).toContain('42');
        expect(datasetText('en', 'declassiii')).not.toBe('');
        expect(numberText('en', 12.345, 2)).toBe('12.35');
    });

    it('happyPath_theYearsToTheNearestLayerTakeTheirPluralForm', () => {
        const years = (count: string, locale: 'ro' | 'en') => reasonText(locale, { code: 'newYear', params: { years: count } });

        expect([years('1', 'en'), years('4', 'en')]).toEqual([
            'The nearest layer is 1 year from this frame',
            'The nearest layer is 4 years from this frame',
        ]);
        expect([years('1', 'ro'), years('4', 'ro'), years('24', 'ro')]).toEqual([
            'Cel mai apropiat strat este la 1 an de acest cadru',
            'Cel mai apropiat strat este la 4 ani de acest cadru',
            'Cel mai apropiat strat este la 24 de ani de acest cadru',
        ]);
        expect(reasonText('en', { code: 'newYear' })).toBe('The nearest layer is {years} years from this frame');
        expect(reasonText('en', { code: 'noLayers' })).toBe('The city has no layer yet: any year is new');
        expect(reasonText('en', { code: 'noLayers', params: { year: '1972', note: 'clear' } })).toBe(
            'The city has no layer yet: any year is new',
        );
    });

    it('badPath_aCountWithoutItsOwnFormTakesTheOtherOne', () => {
        expect([pluralOf('en', 0), pluralOf('en', 1), pluralOf('ro', 2), pluralOf('ro', 100), pluralOf('en', 1.5)]).toEqual([
            'other',
            'one',
            'few',
            'other',
            'other',
        ]);
    });
});
