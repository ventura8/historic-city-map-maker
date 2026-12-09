import { describe, expect, it } from 'vitest';

import { publicLayerCredit } from '../../src/publish/layer-credit.js';

/** The public credit of a layer carries its licence (a layer is published only with one). */
describe('publicLayerCredit', () => {
    it('happyPath_theLicenceJoinsTheAttributionOnce', () => {
        expect(publicLayerCredit({ attribution: 'Arhiva X', rights: { licence: 'PD' } })).toBe('Arhiva X · PD');
        expect(publicLayerCredit({ attribution: 'Arhiva X · PD', rights: { licence: 'PD' } })).toBe('Arhiva X · PD');
        expect(publicLayerCredit({ rights: { licence: 'CC-BY-4.0' } })).toBe('CC-BY-4.0');
    });

    it('badPath_noRightsKeepsTheAttributionAsItIs', () => {
        expect(publicLayerCredit({ attribution: 'Arhiva X' })).toBe('Arhiva X');
        expect(publicLayerCredit({})).toBeUndefined();
    });
});
