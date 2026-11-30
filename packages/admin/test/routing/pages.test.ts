import { describe, expect, it } from 'vitest';

import { PageRegistry } from '../../src/routing/pages.js';

describe('the page registry', () => {
    it('happyPath_undoingAReplacementPutsTheEarlierPageBack', async () => {
        const pages = new PageRegistry();
        pages.register('photos', () => Promise.resolve('hcm-photos-page'));

        const undo = pages.register('photos', () => Promise.resolve('hcm-stand-in-page'));
        await expect(pages.load('photos')).resolves.toBe('hcm-stand-in-page');
        undo();

        await expect(pages.load('photos')).resolves.toBe('hcm-photos-page');
    });

    it('badPath_undoingANewPageLeavesTheRouteWithoutOne', async () => {
        const pages = new PageRegistry();

        pages.register('stories', () => Promise.resolve('hcm-stories-page'))();

        expect(pages.has('stories')).toBe(false);
        await expect(pages.load('stories')).resolves.toBeNull();
    });
});
