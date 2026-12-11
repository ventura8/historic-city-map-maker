import { describe, expect, it } from 'vitest';

import { formatWhen } from '../../../src/admin/editing/states.js';
import type { HistoryItemPort } from '../../../src/admin/history/history-port.js';
import {
    ACTION_FILTERS,
    actionFilterText,
    currentName,
    ENTITY_FILTERS,
    entityFilterText,
    fieldsText,
    nameText,
    summaryText,
} from '../../../src/admin/history/history-text.js';

function makeItem(overrides: Partial<HistoryItemPort> = {}): HistoryItemPort {
    return {
        entryId: 'entry-1',
        path: 'cities/bucharest/pois/gara-de-nord',
        entity: 'poi',
        entityId: 'gara-de-nord',
        action: 'update',
        changedFields: ['title', 'mystery'],
        by: 'admin-1',
        at: '2026-10-17T11:02:00.000Z',
        revertOf: null,
        previous: null,
        name: { ro: 'Gara de Nord', en: 'North Station' },
        ...overrides,
    };
}

describe('history-text', () => {
    it('happyPath_entityAndActionFiltersResolveInBothLanguages', () => {
        expect(ENTITY_FILTERS.map((entity) => entityFilterText('en', entity))).toEqual([
            'Everything',
            'Photos',
            'Places',
            'Stories',
            'Place categories',
            'Layers',
            'City settings',
        ]);
        expect(ENTITY_FILTERS.map((entity) => entityFilterText('ro', entity))).toEqual([
            'Orice',
            'Fotografii',
            'Locuri',
            'Povești',
            'Categorii de locuri',
            'Straturi',
            'Setările orașului',
        ]);
        expect(ACTION_FILTERS.map((action) => actionFilterText('en', action))).toEqual([
            'All changes',
            'Changed',
            'Created',
            'Deleted',
            'Reverted',
        ]);
        expect(ACTION_FILTERS.map((action) => actionFilterText('ro', action))).toEqual([
            'Toate modificările',
            'Modificate',
            'Create',
            'Șterse',
            'Readuse',
        ]);
    });

    it('happyPath_nameTextPicksTheAdminLanguageAndFallsBackToRomanian', () => {
        expect(nameText('en', { name: { ro: 'Gara de Nord', en: 'North Station' }, entity: 'poi', entityId: 'gara-de-nord' })).toBe(
            'North Station',
        );
        expect(nameText('ro', { name: { ro: 'Gara de Nord', en: 'North Station' }, entity: 'poi', entityId: 'gara-de-nord' })).toBe(
            'Gara de Nord',
        );
        expect(nameText('en', { name: { ro: 'Gara de Nord' }, entity: 'poi', entityId: 'gara-de-nord' })).toBe('Gara de Nord');
    });

    it('badPath_nameTextFallsBackToKindAndIdWhenUnnamed', () => {
        expect(nameText('en', { name: null, entity: 'poi', entityId: 'gara-de-nord' })).toBe('Place gara-de-nord');
        expect(nameText('ro', { name: null, entity: 'story', entityId: 's-1' })).toBe('Poveste s-1');
    });

    it('happyPath_currentNameReadsTitleLabelOrName', () => {
        expect(currentName({ title: { ro: 'Gara de Nord', en: 'North Station' } })).toEqual({ ro: 'Gara de Nord', en: 'North Station' });
        expect(currentName({ label: { ro: 'Gări' } })).toEqual({ ro: 'Gări' });
        expect(currentName({ name: { ro: 'București', en: 'Bucharest' } })).toEqual({ ro: 'București', en: 'Bucharest' });
    });

    it('badPath_currentNameReturnsNullWhenMissingOrMalformed', () => {
        expect(currentName(null)).toBeNull();
        expect(currentName(undefined)).toBeNull();
        expect(currentName({})).toBeNull();
        expect(currentName({ title: { ro: 123 }, label: null, name: 'plain' })).toBeNull();
    });

    it('happyPath_summaryTextFormatsActionWhoAndWhen', () => {
        const item = makeItem();
        const whenEn = formatWhen('en', item.at);
        const whenRo = formatWhen('ro', item.at);

        expect(summaryText('en', item, 'admin-1', {})).toBe(`Changed by you on ${whenEn}`);
        expect(summaryText('en', makeItem({ action: 'create' }), 'other', { 'admin-1': 'Ana' })).toBe(`Created by Ana on ${whenEn}`);
        expect(summaryText('ro', makeItem({ action: 'delete' }), 'other', { 'admin-1': 'Ana' })).toBe(`Șters de Ana pe ${whenRo}`);
        expect(summaryText('en', makeItem({ action: 'revert' }), 'admin-1', {})).toBe(`Reverted by you on ${whenEn}`);
    });

    it('happyPath_fieldsTextListsChangedFieldsOrNoFieldsMessage', () => {
        expect(fieldsText('en', makeItem({ changedFields: [] }))).toBe('No field changed.');
        expect(fieldsText('ro', makeItem({ changedFields: [] }))).toBe('Niciun câmp modificat.');
        expect(fieldsText('en', makeItem({ changedFields: ['title', 'mystery'] }))).toBe('Fields: Title, mystery');
        expect(fieldsText('ro', makeItem({ changedFields: ['title', 'mystery'] }))).toBe('Câmpuri: Titlu, mystery');
    });
});
