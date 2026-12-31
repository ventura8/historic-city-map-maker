import { describe, expect, it } from 'vitest';

import { addSheetsOf, detailOf, replaceOf, routedId, sameDetail } from '../../src/imagery/detail-route.js';

describe('imagery addresses', () => {
    it.each(['scene', 'version', 'archive'] as const)('happyPath_opensTheNamed%s', (kind) => {
        const detail = detailOf([kind, 'item']);
        expect(detail).toEqual({ kind, id: 'item' });
        expect(routedId(detail, kind)).toBe('item');
        expect(sameDetail(detail, { kind, id: 'item' })).toBe(true);
    });

    it.each([[], ['scene'], ['unknown', 'item'], ['archive', '../bad']].map((params) => ({ params })))(
        'badPath_ignoresAnInvalidDetailAddress',
        ({ params }) => {
            expect(detailOf(params)).toBeNull();
        },
    );

    it('happyPath_resolvesReplacementAndMissingSheetsAddresses', () => {
        expect(replaceOf(['replace', 'layer'])).toBe('layer');
        expect(addSheetsOf(['add-sheets', 'layer', 'version'])).toEqual({ layerId: 'layer', versionId: 'version' });
        expect(sameDetail(null, null)).toBe(true);
    });

    it.each([[], ['replace'], ['replace', '../bad'], ['scene', 'layer']].map((params) => ({ params })))(
        'badPath_ignoresInvalidReplacementAddresses',
        ({ params }) => {
            expect(replaceOf(params)).toBeNull();
        },
    );

    it.each(
        [[], ['add-sheets'], ['add-sheets', 'layer'], ['add-sheets', '../bad', 'version'], ['add-sheets', 'layer', '../bad']].map(
            (params) => ({ params }),
        ),
    )('badPath_ignoresInvalidMissingSheetsAddresses', ({ params }) => {
        expect(addSheetsOf(params)).toBeNull();
    });

    it('badPath_distinguishesMissingOrDifferentDetails', () => {
        const detail = { kind: 'scene', id: 'item' } as const;
        expect(routedId(null, 'scene')).toBeNull();
        expect(routedId(detail, 'archive')).toBeNull();
        expect(sameDetail(null, detail)).toBe(false);
        expect(sameDetail(detail, null)).toBe(false);
        expect(sameDetail(detail, { kind: 'archive', id: 'item' })).toBe(false);
        expect(sameDetail(detail, { kind: 'scene', id: 'other' })).toBe(false);
    });
});
