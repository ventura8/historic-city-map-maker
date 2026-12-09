import { render } from 'lit';
import { expect, it } from 'vitest';

import { missingSheetsNotice } from '../../../src/admin/imagery/missing-sheets.js';

it('names archive gaps and opens the layer that needs the sheets', () => {
    const host = document.createElement('div');
    render(
        missingSheetsNotice('en', { state: 'published', versionId: 'v1', layerId: 'plan', missingSheets: ['Seria 10', 'Seria 12/B'] }),
        host,
    );
    expect(host.textContent).toContain('Seria 10, Seria 12/B. The map will have gaps there.');
    expect(host.querySelector('a')?.getAttribute('href')).toBe('#/imagery/add-sheets/plan/v1');
    render(missingSheetsNotice('en', { versionId: 'v1', layerId: 'plan', missingSheets: ['Seria 10'] }), host);
    expect(host.textContent).toContain('once this version is on the map');
    for (const inventory of [
        null,
        {},
        { layerId: 'plan', missingSheets: [] },
        { missingSheets: ['Seria 10'] },
        { layerId: 'plan', missingSheets: ['Seria 10'] },
    ]) {
        render(missingSheetsNotice('en', inventory), host);
        expect(host.textContent).toBe('');
    }
});
