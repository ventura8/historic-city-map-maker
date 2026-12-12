import { describe, expect, it } from 'vitest';

import { conflictFields, NOBODY, savedByText } from '../../../src/admin/editing/conflict.js';
import { formatWhen } from '../../../src/admin/editing/states.js';

describe('savedByText', () => {
    it('happyPath_namesTheAdminAndFormattedTimeInBothLanguages', () => {
        const at = '2026-10-17T14:02:00.000Z';
        const who = { self: 'uid-self', people: { 'uid-ana': 'Ana' } };

        expect(savedByText('en', { by: 'uid-ana', at }, who)).toBe(`Saved by Ana on ${formatWhen('en', at)}.`);
        expect(savedByText('ro', { by: 'uid-ana', at }, who)).toBe(`Salvat de Ana la ${formatWhen('ro', at)}.`);
        expect(savedByText('en', { by: 'uid-self', at }, who)).toBe(`Saved by you on ${formatWhen('en', at)}.`);
    });

    it('badPath_omitsTheDateWhenTimestampIsUnparseableAndFallsBackToAnotherAdmin', () => {
        expect(savedByText('en', { by: 'uid-unknown', at: 'not-a-date' }, NOBODY)).toBe('Saved by another admin.');
        expect(savedByText('ro', { by: 'uid-unknown', at: '' }, NOBODY)).toBe('Salvat de alt administrator.');
        expect(savedByText('en', { by: 'uid-ana', at: '' }, { self: null, people: { 'uid-ana': 'Ana' } })).toBe('Saved by Ana.');
    });
});

describe('conflictFields', () => {
    it('happyPath_listsKnownFieldsInTheAdminLanguage', () => {
        expect(conflictFields('en', { fields: ['title', 'year'] })).toBe('Title, Year');
        expect(conflictFields('ro', { fields: ['title', 'year'] })).toBe('Titlul, Anul');
    });

    it('badPath_keepsUnknownFieldNamesAndHandlesEmptyList', () => {
        expect(conflictFields('en', { fields: ['title', 'futureField'] })).toBe('Title, futureField');
        expect(conflictFields('en', { fields: [] })).toBe('');
    });
});
