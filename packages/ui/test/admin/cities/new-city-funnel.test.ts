import { describe, expect, it } from 'vitest';

import type { NewCityViewState } from '../../../src/admin/cities/cities-port.js';
import { newCityFunnel } from '../../../src/admin/cities/new-city-funnel.js';

/**
 * New city's funnel snapshot (`#/cities/new`; `trackFunnel` of `@hcm/shared`): names, area, create, and errors by key.
 * Scenarios: S-A150-HAPPY-FUNNEL-ORDER, S-A150-BAD-STEP-ERROR-CODE-NOT-TEXT.
 */
const AREA = { west: 23.5, south: 46.7, east: 23.7, north: 46.8 };

function cityState(overrides: Partial<NewCityViewState> = {}): NewCityViewState {
    return {
        nameRo: '',
        nameEn: '',
        cityId: '',
        idEdited: false,
        bounds: null,
        problem: null,
        located: null,
        seed: '#8a4b2a',
        map: 'ready',
        busy: false,
        error: null,
        created: null,
        ...overrides,
    };
}

describe('newCityFunnel', () => {
    it('happyPath_namesThenAreaThenCreateCompletesTheFunnel', () => {
        expect(newCityFunnel(cityState())).toEqual({
            wizard: 'new_city',
            order: ['names', 'area', 'create'],
            step: 'names',
            done: [],
            errors: {},
            complete: false,
        });

        expect(newCityFunnel(cityState({ nameRo: 'Cluj', cityId: 'cluj' }))).toMatchObject({
            step: 'area',
            done: ['names'],
            errors: {},
            complete: false,
        });

        expect(newCityFunnel(cityState({ nameRo: 'Cluj', cityId: 'cluj', bounds: AREA }))).toMatchObject({
            step: 'create',
            done: ['names', 'area'],
            errors: {},
            complete: false,
        });

        expect(
            newCityFunnel(
                cityState({
                    nameRo: 'Cluj',
                    cityId: 'cluj',
                    bounds: AREA,
                    created: { cityId: 'cluj', name: 'Cluj' },
                }),
            ),
        ).toMatchObject({
            step: 'create',
            done: ['names', 'area', 'create'],
            errors: {},
            complete: true,
        });
    });

    it('badPath_blankNamesRefusedAreaAndFailedCreateStayOpenAndReportErrorKeys', () => {
        expect(newCityFunnel(cityState({ nameRo: '   ', cityId: 'cluj' }))).toMatchObject({
            step: 'names',
            done: [],
            errors: {},
            complete: false,
        });

        expect(newCityFunnel(cityState({ nameRo: 'Cluj', cityId: '' }))).toMatchObject({
            step: 'names',
            done: [],
            errors: {},
            complete: false,
        });

        expect(
            newCityFunnel(
                cityState({
                    nameRo: 'Cluj',
                    cityId: 'cluj',
                    bounds: AREA,
                    problem: 'validation.tooSmall',
                    error: { key: 'apiError.conflict' },
                }),
            ),
        ).toMatchObject({
            step: 'area',
            done: ['names'],
            errors: {
                area: 'validation.tooSmall',
                create: 'apiError.conflict',
            },
            complete: false,
        });
    });
});
