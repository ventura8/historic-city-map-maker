// The georeferencer's Find a place (S-A16-HAPPY-GEOREF-PLACE-SEARCH, S-A16-BAD-GEOREF-PLACE-SEARCH-NONE).
import { axeViolations } from '@hcm/test-support/axe';
import { html } from 'lit';
import { afterEach, describe, expect, it } from 'vitest';

import type { PlaceFoundPort } from '../../../src/admin/georef/georef-port.js';
import { defineHcmPlaceSearch, type HcmPlaceSearch } from '../../../src/admin/georef/place-search.js';
import { cleanup, fixture, recordEvents, shadowPart } from '../../helpers.js';

defineHcmPlaceSearch();

const UNIRII: PlaceFoundPort = { id: 'p1', title: 'Piața Unirii', subtitle: 'București', center: [26.1027, 44.4268] };

type Search = NonNullable<HcmPlaceSearch['search']>;

async function boxWith(search: Search | undefined): Promise<HcmPlaceSearch> {
    return fixture<HcmPlaceSearch>(html`<hcm-place-search locale="en" .search=${search}></hcm-place-search>`);
}

async function find(element: HcmPlaceSearch, query: string): Promise<void> {
    (shadowPart(element, 'input') as HTMLInputElement).value = query;
    shadowPart(element, 'form').dispatchEvent(new SubmitEvent('submit', { cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    await element.updateComplete;
}

function text(element: HcmPlaceSearch): string {
    return (element.shadowRoot?.textContent ?? '').replaceAll(/\s+/gu, ' ');
}

describe('<hcm-place-search>', () => {
    afterEach(cleanup);

    it('happyPath_aNameFoundIsAButtonThatTakesTheMapThere @S-A16-HAPPY-GEOREF-PLACE-SEARCH', async () => {
        const asked: string[] = [];
        const element = await boxWith((query) => {
            asked.push(query);
            return Promise.resolve([UNIRII]);
        });
        const places = recordEvents<{ center: readonly [number, number] }>(element, 'hcm-place');
        await find(element, '  Piața Unirii ');
        expect(asked).toEqual(['Piața Unirii']);
        expect(text(element)).toContain('Piața Unirii, București');
        expect(await axeViolations(element)).toEqual([]);

        const result = shadowPart(element, 'ul hcm-button');
        result.click();
        await element.updateComplete;
        expect(places).toEqual([{ center: UNIRII.center }]);
        expect(element.shadowRoot?.querySelector('ul')).toBeNull();
        // A place with no address shows its name alone.
        const bare = await boxWith(() => Promise.resolve([{ ...UNIRII, subtitle: '' }]));
        await find(bare, 'Unirii');
        expect(text(bare)).toContain('Piața Unirii');
    });

    it('badPath_noPlaceAFailureAnEmptyNameAndNoMapSaySoOrDoNothing @S-A16-BAD-GEOREF-PLACE-SEARCH-NONE', async () => {
        const none = await boxWith(() => Promise.resolve([]));
        await find(none, 'Atlantis');
        expect(text(none)).toContain('No place called “Atlantis” in the city');

        const failing = await boxWith(() => Promise.reject(new Error('offline')));
        await find(failing, 'Unirii');
        expect(text(failing)).toContain('The place search did not answer');

        let asked = 0;
        const blank = await boxWith(() => {
            asked += 1;
            return Promise.resolve([UNIRII]);
        });
        await find(blank, '   ');
        expect(asked).toBe(0);
        shadowPart(blank, 'hcm-button').click();
        expect(asked).toBe(0);

        const off = await boxWith(undefined);
        expect((shadowPart(off, 'input') as HTMLInputElement).disabled).toBe(true);
        await find(off, 'Unirii');
        expect(text(off)).not.toContain('Searching');
    });

    it('badPath_anOlderAnswerIsDroppedAndLeavingStopsTheSearch', async () => {
        const answers: ((places: readonly PlaceFoundPort[]) => void)[] = [];
        const element = await boxWith(
            () =>
                new Promise((resolve) => {
                    answers.push(resolve);
                }),
        );
        await find(element, 'first');
        expect(text(element)).toContain('Searching…');
        await find(element, 'second');
        answers[0]?.([UNIRII]);
        await new Promise((resolve) => setTimeout(resolve, 0));
        await element.updateComplete;
        expect(text(element)).toContain('Searching…');
        answers[1]?.([]);
        await new Promise((resolve) => setTimeout(resolve, 0));
        await element.updateComplete;
        expect(text(element)).toContain('No place called “second”');
        element.remove();
    });
});
