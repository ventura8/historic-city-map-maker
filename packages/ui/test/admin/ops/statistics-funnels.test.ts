import { WIZARD_IDS, type WizardId } from '@hcm/shared/funnels';
import { render } from 'lit';
import { afterEach, describe, expect, it } from 'vitest';

import type { StatisticsNumbersPort, StepNumbersPort } from '../../../src/admin/crashes/crashes-port.js';
import { funnelsSection, type FunnelNames } from '../../../src/admin/crashes/statistics-funnels.js';
import { NUMBERS } from './statistics-fixtures.js';

const STEP_NAMES: Readonly<Record<string, string>> = {
    names: 'City names',
    area: 'Map area',
};

function makeNames(overrides: Partial<FunnelNames> = {}): FunnelNames {
    return {
        locale: 'en',
        period: '28 days',
        order: (wizard: WizardId) => (wizard === 'new_city' ? ['names', 'area'] : []),
        stepName: (step: string) => STEP_NAMES[step] ?? step,
        wizardName: (wizard: WizardId) => `Wizard ${wizard}`,
        ...overrides,
    };
}

function mountFunnels(names: FunnelNames, steps: readonly StepNumbersPort[]): HTMLElement {
    const host = document.createElement('div');
    document.body.append(host);
    const numbers: StatisticsNumbersPort = { ...NUMBERS, steps };
    render(funnelsSection(names, numbers), host);
    return host;
}

describe('funnelsSection', () => {
    afterEach(() => {
        document.body.replaceChildren();
    });

    it('happyPath_ordersListedStepsFirstThenUnlistedByVisitors_andRendersBarsAndDropOffs', () => {
        const steps: readonly StepNumbersPort[] = [
            { wizard: 'new_city', step: 'extra_low', visitors: 2, averageMs: 5000, errors: [] },
            { wizard: 'new_city', step: 'area', visitors: 6, averageMs: 120_000, errors: [] },
            { wizard: 'new_city', step: 'extra_high', visitors: 8, averageMs: null, errors: [] },
            { wizard: 'new_city', step: 'names', visitors: 10, averageMs: 30_000, errors: [] },
        ];

        const host = mountFunnels(makeNames(), steps);
        const stepItems = [...host.querySelectorAll('[data-funnel="new_city"] li.step')];
        expect(stepItems).toHaveLength(4);
        expect(stepItems.map((item) => item.querySelector('.step-name')?.textContent?.trim())).toEqual([
            'City names names',
            'Map area area',
            'extra_high',
            'extra_low',
        ]);
        expect(stepItems.map((item) => item.querySelector<HTMLElement>('.bar-fill')?.style.getPropertyValue('--hcm-bar'))).toEqual([
            '100%',
            '60%',
            '80%',
            '20%',
        ]);
        expect(stepItems.map((item) => item.querySelectorAll('.step-facts dd')[1]?.textContent?.trim())).toEqual([
            '—',
            '4 (40%)',
            '0 (0%)',
            '6 (75%)',
        ]);
        expect(host.querySelector('[data-statistics-unused]')?.textContent).toContain('28 days');
        expect(host.querySelector('[data-statistics-no-wizard]')).toBeNull();
    });

    it('happyPath_rendersAtMostThreeErrorChipsPerStep_andOmitsEmptyErrorLists', () => {
        const steps: readonly StepNumbersPort[] = [
            { wizard: 'new_city', step: 'names', visitors: 10, averageMs: 30_000, errors: [] },
            {
                wizard: 'new_city',
                step: 'area',
                visitors: 6,
                averageMs: 120_000,
                errors: [
                    { name: 'apiError.invalidRequest', count: 4 },
                    { name: 'err_two', count: 3 },
                    { name: 'err_three', count: 2 },
                    { name: 'err_four', count: 1 },
                ],
            },
        ];

        const host = mountFunnels(makeNames(), steps);
        const stepItems = [...host.querySelectorAll('[data-funnel="new_city"] li.step')];
        expect(stepItems[0]?.querySelector('.step-errors')).toBeNull();
        expect(stepItems[1]?.querySelectorAll('.step-errors li')).toHaveLength(3);
    });

    it('happyPath_omitsQuietNoteWhenEveryWizardHasSteps', () => {
        const steps: readonly StepNumbersPort[] = WIZARD_IDS.map((wizard) => ({
            wizard,
            step: 'only',
            visitors: 5,
            averageMs: 1000,
            errors: [],
        }));

        const host = mountFunnels(makeNames(), steps);
        expect(host.querySelectorAll('[data-funnel]')).toHaveLength(WIZARD_IDS.length);
        expect(host.querySelector('[data-statistics-unused]')).toBeNull();
        expect(host.querySelector('[data-statistics-no-wizard]')).toBeNull();
    });

    it('badPath_rendersNoWizardNoteWhenNoKnownWizardHasSteps', () => {
        const host = mountFunnels(makeNames({ locale: 'ro', period: '28 de zile' }), [
            { wizard: 'unknown_wizard', step: 'one', visitors: 3, averageMs: null, errors: [] },
        ]);

        expect(host.querySelectorAll('[data-funnel]')).toHaveLength(0);
        expect(host.querySelector('[data-statistics-unused]')).toBeNull();
        expect(host.querySelector('[data-statistics-no-wizard]')?.textContent?.trim()).toBe(
            'Niciun asistent n-a fost folosit în ultimele 28 de zile.',
        );
    });

    it('badPath_handlesZeroVisitorsWithoutDivisionByZero', () => {
        const steps: readonly StepNumbersPort[] = [
            { wizard: 'upload', step: 'first', visitors: 0, averageMs: null, errors: [] },
            { wizard: 'upload', step: 'second', visitors: 0, averageMs: null, errors: [] },
        ];

        const host = mountFunnels(makeNames(), steps);
        const stepItems = [...host.querySelectorAll('[data-funnel="upload"] li.step')];
        expect(stepItems).toHaveLength(2);
        expect(stepItems.map((item) => item.querySelector<HTMLElement>('.bar-fill')?.style.getPropertyValue('--hcm-bar'))).toEqual([
            '0%',
            '0%',
        ]);
        expect(stepItems.map((item) => item.querySelectorAll('.step-facts dd')[1]?.textContent?.trim())).toEqual(['—', '—']);
    });
});
