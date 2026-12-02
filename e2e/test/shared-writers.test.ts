import { describe, expect, it } from 'vitest';

import { writesShared } from '../support/shared-writers.js';

const FUNCTIONS = 'http://127.0.0.1:5001/demo-hcm/us-central1';

describe('writesShared', () => {
    it('happyPath_theHarvestTheBrowseCopyAndEverySetupCallableAreFollowed', () => {
        const names = ['imagery-search', 'imagery-browse', 'setup-recordCloud', 'setup-status'];
        expect(names.filter((name) => !writesShared(`${FUNCTIONS}/${name}`, 'POST'))).toEqual([]);
    });

    it('badPath_otherCallablesPreflightsAndLookalikesAreNot', () => {
        expect(writesShared(`${FUNCTIONS}/setup-recordCloud`, 'OPTIONS')).toBe(false);
        expect(writesShared(`${FUNCTIONS}/imagery-join`, 'POST')).toBe(false);
        expect(writesShared(`${FUNCTIONS}/admin-session`, 'POST')).toBe(false);
        expect(writesShared(`${FUNCTIONS}/setup-recordCloud/extra`, 'POST')).toBe(false);
        expect(writesShared('https://example.org/setup-recordCloud', 'POST')).toBe(false);
    });
});
