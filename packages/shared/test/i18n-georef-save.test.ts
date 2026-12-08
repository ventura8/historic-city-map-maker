import { expect, it } from 'vitest';

import { ar } from '../src/i18n/admin-georef/ar.js';
import { en } from '../src/i18n/admin-georef/en.js';
import { fr } from '../src/i18n/admin-georef/fr.js';
import { ja } from '../src/i18n/admin-georef/ja.js';
import { ro } from '../src/i18n/admin-georef/ro.js';

it.each(Object.entries({ ar, en, fr, ja, ro }))('%s distinguishes saving points from resuming processing', (_locale, texts) => {
    expect(texts['adminContent.georef.savePoints']).toMatch(/\S/);
    const confirmation = texts['adminContent.georef.savedPoints'];
    expect(confirmation).toMatch(/\S/);
    expect(confirmation).not.toBe(texts['adminContent.georef.savedResumed']);
    expect(confirmation).not.toBe(texts['adminContent.georef.savedNew']);
});
