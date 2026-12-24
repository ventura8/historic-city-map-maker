import { describe, expect, it } from 'vitest';

import { fieldName, fieldNames } from '../../../src/admin/editing/field-names.js';

describe('field names in the admin language', () => {
    it('happyPath_knownFieldsUseTheAdminCatalogueName', () => {
        expect(fieldName('en', 'title')).toBe('Title');
        expect(fieldName('en', 'defaultVisible')).toBe('Shown at start');
        expect(fieldName('ro', 'title')).toBe('Titlul');
        expect(fieldName('ro', 'defaultVisible')).toBe('Afișat la pornire');
    });

    it('badPath_unknownFieldsKeepTheirStoredName', () => {
        expect(fieldName('en', 'futureServerField')).toBe('futureServerField');
        expect(fieldName('ro', '')).toBe('');
    });

    it('happyPath_severalFieldsJoinInOrderWithFallbackForUnknown', () => {
        expect(fieldNames('en', ['title', 'year'])).toBe('Title, Year');
        expect(fieldNames('ro', ['title', 'customField', 'year'])).toBe('Titlul, customField, Anul');
        expect(fieldNames('en', [])).toBe('');
    });
});
