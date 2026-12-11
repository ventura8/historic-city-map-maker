import { describe, expect, it } from 'vitest';

import { formatWhen } from '../../../src/admin/editing/states.js';
import { describeValue } from '../../../src/admin/history/describe.js';
import { contentText } from '../../../src/admin/shell/text.js';

describe('history value descriptions', () => {
    it('happyPath_absentAndBooleanValuesUseLocaleWords', () => {
        expect(describeValue('en', 'title', undefined)).toBe(contentText('en', 'adminContent.history.value.none'));
        expect(describeValue('en', 'title', null)).toBe(contentText('en', 'adminContent.history.value.none'));
        expect(describeValue('en', 'visible', true)).toBe(contentText('en', 'adminContent.history.value.yes'));
        expect(describeValue('en', 'visible', false)).toBe(contentText('en', 'adminContent.history.value.no'));
    });

    it('happyPath_numbersFormatAsPercentYearOrGroupedNumber', () => {
        expect(describeValue('en', 'opacity', 0.75)).toBe('75%');
        expect(describeValue('en', 'defaultOpacity', 0.5)).toBe('50%');
        expect(describeValue('en', 'year', 1980)).toBe('1980');
        expect(describeValue('en', 'yearStart', 1927)).toBe('1927');
        expect(describeValue('en', 'order', 1980)).toBe(new Intl.NumberFormat('en', { useGrouping: true }).format(1980));
    });

    it('happyPath_stringsAreReturnedAndCappedAtOneThousandCharacters', () => {
        expect(describeValue('en', 'note', 'Bucharest')).toBe('Bucharest');
        const longText = 'a'.repeat(1200);
        expect(describeValue('en', 'note', longText)).toHaveLength(1000);
    });

    it('happyPath_timestampsAndLocalizedTextFormatReadably', () => {
        const seconds = 1760709720;
        expect(describeValue('en', 'updatedAt', { seconds, nanoseconds: 0 })).toBe(
            formatWhen('en', new Date(seconds * 1000).toISOString()),
        );
        expect(describeValue('en', 'title', { ro: 'Centru', en: 'Center' })).toBe('RO: Centru · EN: Center');
        expect(describeValue('en', 'title', { ro: 'Centru' })).toBe('RO: Centru');
    });

    it('happyPath_geometriesReportShapeNameAndPositionCount', () => {
        expect(describeValue('en', 'geometry', { type: 'Point' })).toBe(
            contentText('en', 'adminContent.history.value.geometry', {
                type: contentText('en', 'adminContent.pois.shape.point'),
                count: '1',
            }),
        );
        expect(describeValue('en', 'geometry', { type: 'LineString', points: [{}, {}] })).toBe(
            contentText('en', 'adminContent.history.value.geometry', {
                type: contentText('en', 'adminContent.pois.shape.linestring'),
                count: '2',
            }),
        );
        const polygon = { type: 'Polygon', rings: [{ points: [{}, {}, {}] }, { points: [{}] }, null, {}] };
        expect(describeValue('en', 'geometry', polygon)).toBe(
            contentText('en', 'adminContent.history.value.geometry', {
                type: contentText('en', 'adminContent.pois.shape.polygon'),
                count: '4',
            }),
        );
        expect(describeValue('en', 'geometry', { type: 'MultiPoint' })).toBe(
            contentText('en', 'adminContent.history.value.geometry', { type: 'MultiPoint', count: '0' }),
        );
    });

    it('happyPath_adjustmentsThemePositionAndListsFormatInAdminWords', () => {
        expect(describeValue('en', 'adjustments', {})).toBe(contentText('en', 'adminContent.history.value.none'));
        expect(describeValue('en', 'adjustments', { brightness: 0.5, contrast: 'bad' })).toBe('brightness 50%, contrast ?');
        expect(describeValue('en', 'theme', { seedColor: '#3a5f7d' })).toBe(
            contentText('en', 'adminContent.history.value.theme', { color: '#3a5f7d' }),
        );
        expect(describeValue('en', 'center', { lat: 44.42677, lng: 26.10254 })).toBe('44.42677, 26.10254');
        expect(describeValue('en', 'tags', ['a', 'b', 'c'])).toBe(contentText('en', 'adminContent.history.value.items', { count: '3' }));
    });

    it('badPath_unrecognizedOrMalformedObjectsFallBackToTruncatedJson', () => {
        expect(describeValue('en', 'updatedAt', { seconds: 100 })).toBe('{"seconds":100}');
        expect(describeValue('en', 'center', { lat: 44.4 })).toBe('{"lat":44.4}');
        expect(describeValue('en', 'geometry', { count: 2 })).toBe('{"count":2}');
        expect(describeValue('en', 'theme', { mode: 'dark' })).toBe('{"mode":"dark"}');
        const wide = { payload: 'x'.repeat(250) };
        const described = describeValue('en', 'extra', wide);
        expect(described).toHaveLength(201);
        expect(described.endsWith('…')).toBe(true);
    });
});
