import { html, render } from 'lit';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { duplicateDialog } from '../../../src/admin/pois/poi-duplicate-dialog.js';
import { cleanup, deep, deepText, defineAll, updated } from '../shell/fake-app.js';
import { area, CATEGORIES, editor, poisPage, poisState } from './fixtures.js';

/** The duplicate-place warning on Save: Open the other place, Merge into it, Save anyway or Cancel. */

const DUPLICATE = { id: 'stavropoleos-2', title: { ro: 'Stavropoleos', en: 'Stavropoleos Church' }, category: 'biserici', distanceM: 12 };

function click(element: HTMLElement, selector: string): void {
    deep(element, selector).click();
}

describe('<hcm-pois-page>: a duplicate place on Save', () => {
    beforeAll(defineAll);
    afterEach(cleanup);

    it('happyPath_theWarningNamesTheOtherPlaceAndMergeOpensIt', async () => {
        const store = area(poisState({ editor: editor(), duplicate: DUPLICATE }), { mergeDuplicate: Promise.resolve({ ok: true }) });
        const { element, app } = await poisPage(store, { params: ['stavropoleos'] });

        expect(deepText(element)).toContain('"Stavropoleos Church" (Churches) is 12 m away.');
        click(element, 'hcm-button.duplicate-merge');
        await updated(element);
        await updated(element);

        expect(store.named('mergeDuplicate')).toEqual(['mergeDuplicate']);
        expect(app.named('navigate')).toEqual(['navigate {"id":"pois","params":["stavropoleos-2"]}']);
    });

    it('happyPath_openSaveAnywayAndCancelGoToTheArea', async () => {
        const store = area(poisState({ editor: editor(), duplicate: DUPLICATE }));
        const { element, app } = await poisPage(store, { params: ['stavropoleos'] });

        click(element, 'hcm-button.duplicate-open');
        click(element, 'hcm-button.duplicate-save-anyway');
        deep(element, 'hcm-dialog.duplicate-dialog').dispatchEvent(new CustomEvent('hcm-close'));

        expect(store.named('saveAnyway')).toEqual(['saveAnyway']);
        expect(store.named('dismissDuplicate')).toEqual(['dismissDuplicate', 'dismissDuplicate']);
        expect(app.named('navigate')).toEqual(['navigate {"id":"pois","params":["stavropoleos-2"]}']);
    });

    it('badPath_aRefusedMergeKeepsThePlaceOpen', async () => {
        const store = area(poisState({ editor: editor(), duplicate: DUPLICATE }), { mergeDuplicate: Promise.resolve({ ok: false }) });
        const { element, app } = await poisPage(store, { params: ['stavropoleos'] });

        click(element, 'hcm-button.duplicate-merge');
        await updated(element);
        await updated(element);

        expect(app.named('navigate')).toEqual([]);
    });

    it('happyPath_historyFromThePlaceOpensItsVersions', async () => {
        const store = area(poisState({ editor: editor() }));
        const { element, app } = await poisPage(store, { params: ['stavropoleos'] });

        deep(element, 'hcm-poi-editor').dispatchEvent(new CustomEvent('hcm-history'));

        expect(app.named('navigate')).toEqual(['navigate {"id":"history","params":["poi","stavropoleos"]}']);
    });
});

describe('duplicateDialog', () => {
    it('badPath_anUnknownCategoryShowsItsIdAndOpenWithoutADuplicateDoesNothing', async () => {
        const opened: string[] = [];
        const handlers = {
            open: (id: string) => opened.push(id),
            merge: () => undefined,
            saveAnyway: () => undefined,
            close: () => undefined,
        };
        const box = document.createElement('div');
        document.body.append(box);

        render(html`${duplicateDialog('ro', { ...DUPLICATE, category: 'gone' }, CATEGORIES, handlers)}`, box);
        expect(box.textContent).toContain('(gone)');
        expect(box.textContent).toContain('12 m');
        await updated(deep(box, 'hcm-dialog'));

        render(html`${duplicateDialog('ro', null, CATEGORIES, handlers)}`, box);
        await updated(deep(box, 'hcm-dialog'));
        click(box, 'hcm-button.duplicate-open');
        expect(opened).toEqual([]);
        box.remove();
    });
});
